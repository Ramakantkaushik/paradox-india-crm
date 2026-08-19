-- A cooling-off period for soft nos.
--
-- The goal this serves: a business that says "not interested" on a Tuesday
-- afternoon has not necessarily decided anything. Calling them again next week
-- wastes the lead; calling them in seven weeks, once, after they have had time to
-- look at the review, is a different conversation.
--
-- What this deliberately does NOT do: it does not touch the removal path. An
-- explicit REMOVE still goes straight to do_not_call, immediately, permanently,
-- keyed on the phone number so a duplicate listing of the same shop is covered
-- too. Every report already tells the recipient that is what will happen, and
-- 7,449 of them have been sent. Adding friction there would break a written
-- promise, and it is the single behaviour most likely to get a WhatsApp business
-- number banned.
--
-- So the distinction this adds is between:
--   not_interested  -> a soft no. Snoozed, resurfaces once, still callable.
--   dnc             -> a removal request. Gone, no delay, no friction.
--
-- The lead is preserved by being scheduled, not by being pursued.

alter table leads
  add column if not exists snoozed_until timestamptz,
  add column if not exists snooze_reason text;

create index if not exists idx_lead_snoozed on leads (snoozed_until)
  where snoozed_until is not null;

comment on column leads.snoozed_until is
  'Soft-no cooling off. Hidden from working lists until this passes, then it '
  'resurfaces once. Never set by a removal request.';

insert into app_settings (key, value) values
  ('cooling_off_days', '45'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- set_call_outcome — snooze a soft no instead of burning the lead
-- ---------------------------------------------------------------------------
create or replace function public.set_call_outcome(
  p_call_id        bigint,
  p_outcome        public.call_outcome,
  p_notes          text default null,
  p_status         public.lead_status default null,
  p_next_action_at timestamptz default null,
  p_next_action    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz     bigint;
  v_phone   text;
  v_name    text;
  v_status  public.lead_status;
  v_agent   uuid := auth.uid();
  v_cool    integer;
  v_snooze  timestamptz;
begin
  update public.calls
     set outcome = p_outcome,
         notes   = coalesce(p_notes, notes)
   where id = p_call_id
  returning business_id into v_biz;

  if v_biz is null then
    return jsonb_build_object('ok', false, 'reason', 'no_such_call');
  end if;

  v_status := coalesce(p_status, case p_outcome
    when 'interested'         then 'interested'::public.lead_status
    when 'not_interested'     then 'not_interested'::public.lead_status
    when 'callback_requested' then 'callback'::public.lead_status
    when 'do_not_call'        then 'dnc'::public.lead_status
    when 'connected'          then 'contacted'::public.lead_status
    when 'wrong_number'       then 'unreachable'::public.lead_status
    when 'invalid_number'     then 'unreachable'::public.lead_status
    else null
  end);

  -- A soft no goes to sleep. Not deleted, not suppressed, not called tomorrow.
  if p_outcome = 'not_interested' and coalesce(p_status, 'not_interested') <> 'dnc' then
    select (value #>> '{}')::integer into v_cool
      from public.app_settings where key = 'cooling_off_days';
    v_snooze := now() + make_interval(days => coalesce(v_cool, 45));
  end if;

  update public.leads
     set last_outcome   = p_outcome,
         status         = coalesce(v_status, status),
         next_action_at = coalesce(p_next_action_at, next_action_at),
         next_action    = coalesce(p_next_action, next_action),
         last_touch_at  = now(),
         do_not_call    = do_not_call or (p_outcome = 'do_not_call'),
         snoozed_until  = coalesce(v_snooze, snoozed_until),
         snooze_reason  = case when v_snooze is not null
                               then coalesce(p_notes, 'Said not interested on a call')
                               else snooze_reason end,
         notes          = case
                            when p_notes is null or p_notes = '' then notes
                            else trim(both e'\n' from
                                 coalesce(notes || e'\n', '') ||
                                 to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') ||
                                 ' — ' || p_notes)
                          end
   where business_id = v_biz;

  -- A removal request is honoured here and now, by phone number, with no delay
  -- and no confirmation step. This is the promise printed on every report.
  if p_outcome = 'do_not_call' then
    select phone, name into v_phone, v_name from public.businesses where id = v_biz;
    if v_phone is not null then
      insert into public.do_not_call (phone, business_id, business_name, reason, added_by)
      values (v_phone, v_biz, v_name,
              coalesce(p_notes, 'Asked to be removed on call'), v_agent)
      on conflict (phone) do nothing;
    end if;
  end if;

  insert into public.activities (business_id, kind, channel, direction, outcome, body, meta, actor)
  values (v_biz, 'call', 'call', 'out', p_outcome, p_notes,
          jsonb_build_object('call_id', p_call_id, 'snoozed_until', v_snooze), v_agent);

  if p_next_action_at is not null then
    insert into public.tasks (business_id, title, due_at, assigned_to)
    values (v_biz, coalesce(p_next_action, 'Follow up'), p_next_action_at, v_agent);
  end if;

  return jsonb_build_object(
    'ok', true, 'business_id', v_biz, 'status', v_status,
    'snoozed_until', v_snooze);
end;
$$;

-- ---------------------------------------------------------------------------
-- unsnooze_lead — a conscious, logged override
-- ---------------------------------------------------------------------------
-- Waking a lead early is allowed, because the operator may know something the
-- database does not. It is recorded, so "we called them again three days after
-- they said no" is answerable rather than invisible.
create or replace function public.unsnooze_lead(
  p_business_id bigint,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_agent uuid := auth.uid();
begin
  update public.leads
     set snoozed_until = null,
         snooze_reason = null,
         last_touch_at = now()
   where business_id = p_business_id;

  insert into public.activities (business_id, kind, direction, body, actor)
  values (p_business_id, 'note', 'out',
          coalesce(p_note, 'Cooling-off period ended early by hand'), v_agent);
end;
$$;

-- ---------------------------------------------------------------------------
-- dial_precheck — warn on a snoozed lead, do not block
-- ---------------------------------------------------------------------------
-- A call is a judgement call. The operator may have a reason, so this surfaces
-- the fact and the date and lets them decide.
create or replace function public.dial_precheck(p_business_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz          record;
  v_cap          integer;
  v_today        integer;
  v_dnc          boolean;
  v_lead_dnc     boolean;
  v_attempts     integer;
  v_max_attempts integer;
  v_snoozed      timestamptz;
  v_window       jsonb;
  v_local_time   time;
  v_warnings     text[] := '{}';
begin
  select id, name, phone, phone_kind, city
    into v_biz
    from public.businesses
   where id = p_business_id;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'no_such_business');
  end if;

  if v_biz.phone is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_phone',
      'detail', 'This business has no parseable phone number.');
  end if;

  select exists (select 1 from public.do_not_call where phone = v_biz.phone)
    into v_dnc;
  select coalesce(do_not_call, false), coalesce(attempts, 0), snoozed_until
    into v_lead_dnc, v_attempts, v_snoozed
    from public.leads where business_id = p_business_id;

  if v_dnc or coalesce(v_lead_dnc, false) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'do_not_call',
      'detail', 'This business asked to be removed.');
  end if;

  select (value #>> '{}')::integer into v_cap
    from public.app_settings where key = 'daily_call_cap';
  select count(*) into v_today
    from public.calls
   where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata');

  if v_cap is not null and v_today >= v_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap_reached',
      'detail', format('%s calls already placed today (cap %s).', v_today, v_cap));
  end if;

  if v_snoozed is not null and v_snoozed > now() then
    v_warnings := v_warnings || format(
      'They said no recently. Cooling off until %s.',
      to_char(v_snoozed at time zone 'Asia/Kolkata', 'DD Mon YYYY'));
  end if;

  select (value #>> '{}')::integer into v_max_attempts
    from public.app_settings where key = 'max_attempts';
  if v_max_attempts is not null and coalesce(v_attempts, 0) >= v_max_attempts then
    v_warnings := v_warnings || format('Already attempted %s times.', v_attempts);
  end if;

  select value into v_window from public.app_settings where key = 'call_window';
  if v_window is not null then
    v_local_time := (now() at time zone coalesce(v_window ->> 'tz', 'Asia/Kolkata'))::time;
    if v_local_time < (v_window ->> 'start')::time
       or v_local_time > (v_window ->> 'end')::time then
      v_warnings := v_warnings || format(
        'Outside the %s-%s calling window.',
        v_window ->> 'start', v_window ->> 'end');
    end if;
  end if;

  if v_biz.phone_kind = 'landline' then
    v_warnings := v_warnings || 'Landline: likely a switchboard rather than the owner.';
  end if;

  return jsonb_build_object(
    'allowed',      true,
    'phone',        v_biz.phone,
    'name',         v_biz.name,
    'city',         v_biz.city,
    'phone_kind',   v_biz.phone_kind,
    'attempts',     coalesce(v_attempts, 0),
    'calls_today',  v_today,
    'daily_cap',    v_cap,
    'snoozed_until', v_snoozed,
    'warnings',     to_jsonb(v_warnings));
end;
$$;

-- ---------------------------------------------------------------------------
-- whatsapp_precheck — refuse while snoozed
-- ---------------------------------------------------------------------------
-- Stricter than the phone on purpose. They already have the review, and an
-- unsolicited message to someone who just said no is precisely the report that
-- gets a business number banned. Waking the lead is a deliberate act.
create or replace function public.whatsapp_precheck(p_business_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz     record;
  v_number  text;
  v_source  text;
  v_dnc     boolean;
  v_cap     integer;
  v_today   integer;
  v_days    integer;
  v_tmpl    text;
  v_sender  text;
  v_name    text;
begin
  select b.id, b.name, b.city, b.domain, b.website, b.phone, b.phone_kind,
         b.whatsapp, r.top_gap, r.capability_score, r.report_file, r.opener,
         coalesce(l.do_not_call, false) as lead_dnc,
         l.snoozed_until
    into v_biz
    from public.businesses b
    left join public.reports r on r.business_id = b.id
    left join public.leads   l on l.business_id = b.id
   where b.id = p_business_id;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'no_such_business');
  end if;

  if v_biz.report_file is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_report',
      'detail', 'There is no report to send for this business.');
  end if;

  select exists (select 1 from public.do_not_call d where d.phone = v_biz.phone)
    into v_dnc;
  if v_dnc or v_biz.lead_dnc then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'do_not_call',
      'detail', 'This business asked to be removed.');
  end if;

  if v_biz.snoozed_until is not null and v_biz.snoozed_until > now() then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'cooling_off',
      'detail', format(
        'They said no recently. Cooling off until %s — end it from the lead page '
        'if you have a reason to message them now.',
        to_char(v_biz.snoozed_until at time zone 'Asia/Kolkata', 'DD Mon YYYY')));
  end if;

  if v_biz.whatsapp is not null then
    v_number := v_biz.whatsapp;
    v_source := 'whatsapp_field';
  elsif v_biz.phone_kind = 'mobile' then
    v_number := v_biz.phone;
    v_source := 'mobile_phone';
  else
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_whatsapp_number',
      'detail', 'No WhatsApp number, and the phone on file is not a mobile.');
  end if;

  select (value #>> '{}')::integer into v_cap
    from public.app_settings where key = 'whatsapp_daily_cap';
  select count(*) into v_today
    from public.activities
   where kind = 'whatsapp'
     and at >= date_trunc('day', now() at time zone 'Asia/Kolkata');

  if v_cap is not null and v_today >= v_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap_reached',
      'detail', format('%s WhatsApp messages already sent today (cap %s).',
                       v_today, v_cap));
  end if;

  select (value #>> '{}')::integer into v_days
    from public.app_settings where key = 'share_link_days';
  select (value #>> '{}') into v_tmpl
    from public.app_settings where key = 'whatsapp_template';
  select (value #>> '{}') into v_sender
    from public.app_settings where key = 'sender_name';

  v_name := trim(split_part(coalesce(v_biz.name, ''), '|', 1));
  if length(v_name) > 36 then
    v_name := trim(split_part(v_name, ' - ', 1));
  end if;
  if v_name = '' or length(v_name) > 36 then
    v_name := 'there';
  end if;

  return jsonb_build_object(
    'allowed',      true,
    'number',       v_number,
    'number_source', v_source,
    'name',         v_name,
    'full_name',    v_biz.name,
    'city',         v_biz.city,
    'domain',       coalesce(v_biz.domain, v_biz.website),
    'top_gap',      lower(coalesce(v_biz.top_gap, 'a few things worth fixing')),
    'score',        v_biz.capability_score,
    'report_file',  v_biz.report_file,
    'template',     v_tmpl,
    'sender',       coalesce(v_sender, 'The Paradox'),
    'share_days',   coalesce(v_days, 14),
    'sent_today',   v_today,
    'daily_cap',    v_cap);
end;
$$;

grant execute on function
  public.set_call_outcome(bigint, public.call_outcome, text, public.lead_status, timestamptz, text),
  public.unsnooze_lead(bigint, text),
  public.dial_precheck(bigint),
  public.whatsapp_precheck(bigint)
  to authenticated;
