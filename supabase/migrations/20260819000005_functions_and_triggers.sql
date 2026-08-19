-- Functions and triggers.
--
-- Every function sets an empty search_path and fully qualifies its references,
-- so a caller cannot shadow `businesses` with a temp table and change what the
-- function does.

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['agents', 'leads', 'calls', 'deals', 'meetings']
  loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', t, t);
    execute format(
      'create trigger trg_%s_updated before update on public.%I
         for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- new auth user -> agents row
-- ---------------------------------------------------------------------------
-- The first account created becomes the admin. This is a single-operator system
-- today, so there is nobody to grant that role manually.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_first boolean;
begin
  select count(*) = 0 into v_is_first from public.agents;

  insert into public.agents (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    case when v_is_first then 'admin' else 'agent' end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_auth_user_created on auth.users;
create trigger trg_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- ensure_lead — create the sparse lead row on first touch
-- ---------------------------------------------------------------------------
create or replace function public.ensure_lead(p_business_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.leads (business_id)
  values (p_business_id)
  on conflict (business_id) do nothing;
$$;

-- ---------------------------------------------------------------------------
-- dial_precheck — the only sanctioned way to get a number to dial
-- ---------------------------------------------------------------------------
-- Returns the number plus an explicit allow/deny, so the caller cannot dial a
-- suppressed business by forgetting to check. Reasons are returned rather than
-- raised so the UI can explain itself.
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
  select coalesce(do_not_call, false), coalesce(attempts, 0)
    into v_lead_dnc, v_attempts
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

  select (value #>> '{}')::integer into v_max_attempts
    from public.app_settings where key = 'max_attempts';
  if v_max_attempts is not null and coalesce(v_attempts, 0) >= v_max_attempts then
    v_warnings := v_warnings || format('Already attempted %s times.', v_attempts);
  end if;

  -- Outside the calling window is a warning, not a block: the operator may have
  -- a good reason, and a hard block would strand callbacks agreed for 9am.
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
    'warnings',     to_jsonb(v_warnings));
end;
$$;

-- ---------------------------------------------------------------------------
-- register_call — record a placed call and move the lead in one transaction
-- ---------------------------------------------------------------------------
create or replace function public.register_call(
  p_business_id bigint,
  p_call_sid    text,
  p_to          text,
  p_from        text,
  p_agent_number text,
  p_mode        text,
  p_record      boolean,
  p_queue_day   integer default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_call_id bigint;
  v_agent   uuid := auth.uid();
begin
  perform public.ensure_lead(p_business_id);

  insert into public.calls (
    business_id, agent_id, twilio_call_sid, to_number, from_number,
    agent_number, mode, record, status, queue_day)
  values (
    p_business_id, v_agent, p_call_sid, p_to, p_from,
    p_agent_number, p_mode, coalesce(p_record, false), 'initiated', p_queue_day)
  on conflict (twilio_call_sid) do update
    set status = 'initiated'
  returning id into v_call_id;

  update public.leads
     set attempts       = attempts + 1,
         last_called_at = now(),
         last_touch_at  = now(),
         -- 'attempted' only while nothing better is known. A lead already marked
         -- interested must not be demoted by the act of dialling it again.
         status = case
                    when status in ('new', 'queued', 'attempted') then 'attempted'
                    else status
                  end,
         assigned_to = coalesce(assigned_to, v_agent)
   where business_id = p_business_id;

  insert into public.activities (business_id, kind, channel, direction, body, meta, actor)
  values (
    p_business_id, 'call', 'call', 'out',
    format('Dialled %s (%s)', p_to, p_mode),
    jsonb_build_object('call_sid', p_call_sid, 'mode', p_mode, 'call_id', v_call_id),
    v_agent);

  return v_call_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- set_call_outcome — the agent's disposition after hanging up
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
  v_biz    bigint;
  v_phone  text;
  v_name   text;
  v_status public.lead_status;
  v_agent  uuid := auth.uid();
begin
  update public.calls
     set outcome = p_outcome,
         notes   = coalesce(p_notes, notes)
   where id = p_call_id
  returning business_id into v_biz;

  if v_biz is null then
    return jsonb_build_object('ok', false, 'reason', 'no_such_call');
  end if;

  -- An explicit status from the agent wins; otherwise derive the obvious one and
  -- leave anything ambiguous (no_answer, gatekeeper) for the agent to decide.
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

  update public.leads
     set last_outcome   = p_outcome,
         status         = coalesce(v_status, status),
         next_action_at = coalesce(p_next_action_at, next_action_at),
         next_action    = coalesce(p_next_action, next_action),
         last_touch_at  = now(),
         do_not_call    = do_not_call or (p_outcome = 'do_not_call'),
         notes          = case
                            when p_notes is null or p_notes = '' then notes
                            else trim(both e'\n' from
                                 coalesce(notes || e'\n', '') ||
                                 to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') ||
                                 ' — ' || p_notes)
                          end
   where business_id = v_biz;

  -- Honour a removal request immediately and by phone number, so a duplicate
  -- listing of the same shop under a different id is also protected.
  if p_outcome = 'do_not_call' then
    select phone, name into v_phone, v_name from public.businesses where id = v_biz;
    if v_phone is not null then
      insert into public.do_not_call (phone, business_id, business_name, reason, added_by)
      values (v_phone, v_biz, v_name, coalesce(p_notes, 'Asked to be removed on call'), v_agent)
      on conflict (phone) do nothing;
    end if;
  end if;

  insert into public.activities (business_id, kind, channel, direction, outcome, body, meta, actor)
  values (v_biz, 'call', 'call', 'out', p_outcome, p_notes,
          jsonb_build_object('call_id', p_call_id), v_agent);

  if p_next_action_at is not null then
    insert into public.tasks (business_id, title, due_at, assigned_to)
    values (v_biz, coalesce(p_next_action, 'Follow up'), p_next_action_at, v_agent);
  end if;

  return jsonb_build_object('ok', true, 'business_id', v_biz, 'status', v_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- set_lead_status / add_note
-- ---------------------------------------------------------------------------
create or replace function public.set_lead_status(
  p_business_id bigint,
  p_status      public.lead_status,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_agent uuid := auth.uid();
begin
  perform public.ensure_lead(p_business_id);

  update public.leads
     set status        = p_status,
         last_touch_at = now(),
         do_not_call   = do_not_call or (p_status = 'dnc'),
         assigned_to   = coalesce(assigned_to, v_agent)
   where business_id = p_business_id;

  insert into public.activities (business_id, kind, direction, body, meta, actor)
  values (p_business_id, 'status_change', 'out',
          coalesce(p_note, 'Status set to ' || p_status),
          jsonb_build_object('status', p_status), v_agent);

  if p_status = 'dnc' then
    insert into public.do_not_call (phone, business_id, business_name, reason, added_by)
    select b.phone, b.id, b.name, coalesce(p_note, 'Marked DNC in CRM'), v_agent
      from public.businesses b
     where b.id = p_business_id and b.phone is not null
    on conflict (phone) do nothing;
  end if;
end;
$$;

create or replace function public.add_note(
  p_business_id bigint,
  p_body        text,
  p_channel     public.outreach_channel default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_agent uuid := auth.uid();
begin
  perform public.ensure_lead(p_business_id);

  insert into public.activities (business_id, kind, channel, direction, body, actor)
  values (p_business_id, 'note', p_channel, 'out', p_body, v_agent)
  returning id into v_id;

  update public.leads set last_touch_at = now() where business_id = p_business_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- queue claiming — stops two agents dialling the same shop
-- ---------------------------------------------------------------------------
-- A lock older than 15 minutes is treated as abandoned: an agent who closes the
-- tab mid-call must not park a lead permanently.
create or replace function public.claim_next_in_queue(p_day integer default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz   bigint;
  v_agent uuid := auth.uid();
begin
  select q.business_id into v_biz
    from public.call_queue q
    join public.businesses b on b.id = q.business_id
    left join public.leads l on l.business_id = q.business_id
   where not q.done
     and (p_day is null or q.day = p_day)
     and b.phone is not null
     and coalesce(l.do_not_call, false) = false
     and not exists (select 1 from public.do_not_call d where d.phone = b.phone)
     and (l.locked_by is null
          or l.locked_by = v_agent
          or l.locked_at < now() - interval '15 minutes')
   order by q.day, q.position, q.id
   limit 1
   for update of q skip locked;

  if v_biz is null then
    return null;
  end if;

  perform public.ensure_lead(v_biz);
  update public.leads
     set locked_by = v_agent, locked_at = now()
   where business_id = v_biz;

  return v_biz;
end;
$$;

create or replace function public.release_lead(p_business_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.leads
     set locked_by = null, locked_at = null
   where business_id = p_business_id
     and (locked_by = auth.uid() or locked_by is null);
$$;

create or replace function public.mark_queue_done(p_business_id bigint, p_day integer default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.call_queue
     set done = true, done_at = now()
   where business_id = p_business_id
     and (p_day is null or day = p_day);
$$;

-- ---------------------------------------------------------------------------
-- call_activity — daily counts for the dashboard chart
-- ---------------------------------------------------------------------------
create or replace function public.call_activity(p_days integer default 30)
returns table (day date, calls bigint, connected bigint, interested bigint)
language sql
stable
set search_path = ''
as $$
  select d::date                                                  as day,
         count(c.id)                                              as calls,
         count(c.id) filter (where c.outcome in ('connected', 'interested',
                                                 'callback_requested', 'gatekeeper')) as connected,
         count(c.id) filter (where c.outcome = 'interested')       as interested
    from generate_series(
           (now() at time zone 'Asia/Kolkata')::date - (p_days - 1),
           (now() at time zone 'Asia/Kolkata')::date,
           interval '1 day') as d
    left join public.calls c
           on (c.started_at at time zone 'Asia/Kolkata')::date = d::date
   group by d
   order by d;
$$;

-- ---------------------------------------------------------------------------
-- filter_facets — distinct values with counts, for the filter sidebar
-- ---------------------------------------------------------------------------
-- One round trip instead of six select-distincts over 230,033 rows.
create or replace function public.filter_facets()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'states', (
      select coalesce(jsonb_agg(x order by x->>'value'), '[]'::jsonb) from (
        select jsonb_build_object('value', state, 'count', count(*)) as x
          from public.businesses where state is not null
         group by state) s),
    'cities', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', city, 'count', count(*)) as x
          from public.businesses where city is not null
         group by city order by count(*) desc limit 300) s),
    'categories', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', category, 'count', count(*)) as x
          from public.businesses where category is not null
         group by category order by count(*) desc) s),
    'families', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', family, 'count', count(*)) as x
          from public.businesses where family is not null and family <> ''
         group by family order by count(*) desc) s),
    'top_gaps', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', top_gap, 'count', count(*)) as x
          from public.reports where top_gap is not null and top_gap <> ''
         group by top_gap order by count(*) desc) s),
    'openers', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', opener, 'count', count(*)) as x
          from public.call_sheet where opener is not null and opener <> ''
         group by opener order by count(*) desc) s),
    'statuses', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', status, 'count', count(*)) as x
          from public.leads group by status order by count(*) desc) s)
  );
$$;
