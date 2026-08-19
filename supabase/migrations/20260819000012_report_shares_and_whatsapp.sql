-- Shareable report links and the WhatsApp send path.
--
-- The report pages live in a private bucket and the CRM serves them only to a
-- signed-in agent. To actually send a business its own review we need a link
-- that opens without a login — but not a permanent public URL, and not a raw
-- signed Storage URL (which is an unrevocable bearer token pointing at the
-- project's storage host).
--
-- So each send mints a row here. The link is /r/<token>, it expires, it can be
-- revoked, and opening it is recorded. That last part is the useful bit: knowing
-- a business opened their report is the best reason to call them back.

create table if not exists report_shares (
  token           text primary key,
  business_id     bigint not null references businesses(id) on delete cascade,
  created_by      uuid references agents(id) on delete set null,
  channel         outreach_channel not null default 'whatsapp',
  expires_at      timestamptz not null,
  revoked         boolean not null default false,
  first_viewed_at timestamptz,
  last_viewed_at  timestamptz,
  view_count      integer not null default 0,
  created_at      timestamptz not null default now()
);

create index if not exists idx_share_biz     on report_shares (business_id, created_at desc);
create index if not exists idx_share_live    on report_shares (expires_at) where not revoked;
create index if not exists idx_share_viewed  on report_shares (first_viewed_at)
  where first_viewed_at is not null;

-- ---------------------------------------------------------------------------
-- settings: the message copy and the WhatsApp cap
-- ---------------------------------------------------------------------------
-- The template lives in the database so the wording can change without a
-- deploy. Placeholders are substituted in the API route:
--   {name} {city} {domain} {top_gap} {score} {link} {sender}
--
-- The cap is separate from the call cap and deliberately lower. WhatsApp bans
-- business numbers for unsolicited bulk messaging, and unlike a phone call there
-- is no ambiguity about volume: every send is a logged, attributable event.
insert into app_settings (key, value) values
  ('whatsapp_daily_cap', '40'::jsonb),
  ('share_link_days',    '14'::jsonb),
  ('sender_name',        '"Ramakant"'::jsonb),
  -- Cast to text explicitly: adjacent string literals concatenate to an
  -- `unknown`-typed value, and to_jsonb cannot resolve a polymorphic argument
  -- from that.
  ('whatsapp_template', to_jsonb((
     E'Hi {name} — {sender} here, from The Paradox.\n\n'
     'We ran a free check on {domain} and wrote up what we found. '
     'Short page, no login needed:\n{link}\n\n'
     'The clearest gap we saw: {top_gap}.\n\n'
     'Happy to talk it through, or if it is not useful just reply REMOVE and '
     'I will delete your record.')::text))
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- whatsapp_precheck — the same shape of guard rail as dial_precheck
-- ---------------------------------------------------------------------------
-- Returns the number to message plus everything needed to build the text, so the
-- API route never has to decide who may be contacted.
--
-- Number choice matters: businesses.whatsapp is filled for under 5% of the
-- reportable set, but 99% have a phone and most Indian mobiles are on WhatsApp.
-- So it falls back to the phone only when that phone is a mobile — messaging a
-- landline switchboard on WhatsApp goes nowhere.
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
         coalesce(l.do_not_call, false) as lead_dnc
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

  -- Names in this data carry marketing tails: 'Dr Vishal Rampuri | SIYASHA -
  -- Centre for Advanced Cosmetic Surgery | Laser Skin Hair Clinic'. Addressing
  -- someone by all of that reads like a mail merge, which is the one thing the
  -- message must not look like.
  v_name := trim(split_part(coalesce(v_biz.name, ''), '|', 1));
  if length(v_name) > 42 then
    v_name := trim(split_part(v_name, ' - ', 1));
  end if;
  if v_name = '' then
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

-- ---------------------------------------------------------------------------
-- register_whatsapp — mint the share, log the touch, move the lead
-- ---------------------------------------------------------------------------
create or replace function public.register_whatsapp(
  p_business_id bigint,
  p_token       text,
  p_number      text,
  p_days        integer default 14,
  p_body        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent uuid := auth.uid();
begin
  perform public.ensure_lead(p_business_id);

  insert into public.report_shares (
    token, business_id, created_by, channel, expires_at)
  values (
    p_token, p_business_id, v_agent, 'whatsapp',
    now() + make_interval(days => greatest(1, coalesce(p_days, 14))));

  insert into public.activities (
    business_id, kind, channel, direction, body, meta, actor)
  values (
    p_business_id, 'whatsapp', 'whatsapp', 'out',
    coalesce(p_body, format('Sent the review on WhatsApp to %s', p_number)),
    jsonb_build_object('number', p_number, 'token', p_token), v_agent);

  -- A WhatsApp send is a real touch, but it is not a conversation. It moves a
  -- cold lead to 'attempted' and leaves anything further along alone.
  update public.leads
     set last_touch_at = now(),
         status = case when status = 'new' then 'attempted'::public.lead_status
                       else status end,
         assigned_to = coalesce(assigned_to, v_agent)
   where business_id = p_business_id;

  return jsonb_build_object('ok', true, 'token', p_token);
end;
$$;

-- ---------------------------------------------------------------------------
-- record_share_view — called by the public /r/<token> route
-- ---------------------------------------------------------------------------
-- Returns the storage path only when the token is live, so validation and
-- lookup cannot be separated by a caller who skips the first step.
create or replace function public.record_share_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share record;
  v_path  text;
begin
  select s.token, s.business_id, s.revoked, s.expires_at, s.first_viewed_at
    into v_share
    from public.report_shares s
   where s.token = p_token;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_share.revoked then
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;
  if v_share.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  select storage_path into v_path
    from public.reports where business_id = v_share.business_id;
  if v_path is null then
    return jsonb_build_object('ok', false, 'reason', 'no_report');
  end if;

  update public.report_shares
     set view_count      = view_count + 1,
         first_viewed_at  = coalesce(first_viewed_at, now()),
         last_viewed_at   = now()
   where token = p_token;

  -- Log the first open only. Every subsequent refresh would otherwise bury the
  -- timeline under noise, and the interesting fact is "they looked".
  if v_share.first_viewed_at is null then
    insert into public.activities (business_id, kind, channel, direction, body, meta)
    values (v_share.business_id, 'report', 'whatsapp', 'in',
            'Opened their review',
            jsonb_build_object('token', p_token));
  end if;

  return jsonb_build_object(
    'ok', true,
    'storage_path', v_path,
    'business_id', v_share.business_id,
    'first_view', v_share.first_viewed_at is null);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table report_shares enable row level security;

drop policy if exists shares_rw on report_shares;
create policy shares_rw on report_shares
  for all to authenticated
  using ((select public.is_active_agent()))
  with check ((select public.is_active_agent()));

grant select, insert, update, delete on report_shares to authenticated;

grant execute on function
  public.whatsapp_precheck(bigint),
  public.register_whatsapp(bigint, text, text, integer, text),
  public.record_share_view(text)
  to authenticated;

-- record_share_view is called by the public link route through the service role,
-- which bypasses RLS; anon is granted nothing here.

-- ---------------------------------------------------------------------------
-- v_lead gains the share signals
-- ---------------------------------------------------------------------------
drop view if exists v_lead;
create view v_lead
  with (security_invoker = on)
as
with queue as (
  select distinct on (business_id)
         business_id, day, done, talking_point, position
    from call_queue
   order by business_id, done asc, day asc
),
shares as (
  -- One row per business: the most recent share, plus whether any was opened.
  select business_id,
         max(created_at)                        as last_shared_at,
         max(first_viewed_at)                   as last_viewed_at,
         bool_or(first_viewed_at is not null)   as share_opened,
         count(*)                               as share_count
    from report_shares
   where not revoked
   group by business_id
)
select
  b.id                                    as business_id,
  b.name,
  b.name_norm,
  b.category,
  b.family,
  b.city,
  b.locality,
  b.state,
  b.city_raw,
  b.phone,
  b.phone_kind,
  b.whatsapp,
  b.email,
  b.email_source,
  b.website,
  b.domain,
  b.is_builder_site,
  b.chain_size,
  b.instagram,
  b.facebook,
  b.linkedin,
  b.twitter,
  b.address,
  b.rating,
  b.reviews,
  b.maps_url,
  b.has_website,
  b.source,
  b.channel_mask,
  b.channel_count,
  b.has_phone,
  b.has_whatsapp,
  b.has_email,
  b.has_instagram,
  b.has_facebook,
  b.has_linkedin,
  b.has_twitter,
  b.has_maps,

  -- Can this business be reached on WhatsApp at all: an explicit wa number, or
  -- a mobile. Precomputed so the list can render the button without repeating
  -- the rule in the UI.
  (b.whatsapp is not null or b.phone_kind = 'mobile') as whatsapp_reachable,
  coalesce(b.whatsapp, case when b.phone_kind = 'mobile' then b.phone end)
                                          as whatsapp_number,

  b.has_report,
  r.report_file,
  r.storage_path,
  r.capability_score,
  r.band,
  r.critical_gaps,
  r.total_gaps,
  r.present,
  r.measured,
  r.pages_read,
  r.top_gap,
  r.opener,
  r.point_1,
  r.point_2,
  r.point_3,
  r.site_verdict,
  r.site_note,
  r.total_findings,

  a.score                                  as audit_score,
  a.criticality                            as audit_criticality,
  a.issue_count                            as audit_issues,
  a.critical                               as audit_critical,
  a.https,
  a.no_viewport,
  a.no_schema,
  a.no_h1,
  a.missing_security_headers,

  os.priority                              as seed_priority,
  os.tier                                  as seed_tier,
  os.suggested_package,

  coalesce(l.status, 'new'::public.lead_status) as status,
  l.last_outcome,
  l.assigned_to,
  l.priority,
  coalesce(l.attempts, 0)                  as attempts,
  l.last_called_at,
  l.last_touch_at,
  l.next_action_at,
  l.next_action,
  coalesce(l.tags, '{}'::text[])           as tags,
  coalesce(l.do_not_call, false)           as do_not_call,
  l.locked_by,
  l.locked_at,
  (l.business_id is not null)              as is_lead,
  (l.last_called_at is null)               as never_called,

  q.day                                    as queue_day,
  q.done                                   as queue_done,
  q.position                               as queue_position,
  q.talking_point,

  sh.last_shared_at,
  sh.last_viewed_at                        as report_viewed_at,
  coalesce(sh.share_opened, false)         as report_opened,
  coalesce(sh.share_count, 0)              as share_count,

  (dnc.phone is not null)                  as phone_suppressed
from businesses b
left join reports       r   on r.business_id  = b.id
left join audits        a   on a.business_id  = b.id
left join outreach_seed os  on os.business_id = b.id
left join leads         l   on l.business_id  = b.id
left join queue         q   on q.business_id  = b.id
left join shares        sh  on sh.business_id = b.id
left join do_not_call   dnc on dnc.phone      = b.phone;

comment on view v_lead is
  'Denormalised lead surface, exactly one row per business. has_report is an '
  'indexed column maintained by the ETL. report_opened says a business actually '
  'looked at the review we sent, which is the strongest callback signal here.';

grant select on v_lead to authenticated;
