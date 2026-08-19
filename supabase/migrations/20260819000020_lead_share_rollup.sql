-- Make v_lead countable again.
--
-- Adding the share and queue CTEs took an exact count on the leads list from
-- ~580 ms to ~6,400 ms cold. The reason is left-join removal: Postgres can drop
-- a LEFT JOIN entirely when the join key is provably unique and none of its
-- columns are used, which is what kept a count over 230,033 rows cheap despite
-- the view joining eight tables. A CTE carries no uniqueness proof, so both new
-- joins became mandatory and dragged the other joins in with them.
--
-- Two changes, both of which are also better modelling:
--
--   1. Share state moves onto `leads`, where it belongs. "We sent them the
--      review and they opened it" is lead state, not a fact to re-aggregate on
--      every page load. report_shares stays as the token store and audit trail.
--
--   2. call_queue gets a unique index on business_id. A business should be on
--      one dialling day at a time; being scheduled for both day 2 and day 7 was
--      never intended and was the only reason the CTE needed DISTINCT ON.

-- ---------------------------------------------------------------------------
alter table leads
  add column if not exists share_count      integer not null default 0,
  add column if not exists last_shared_at   timestamptz,
  add column if not exists report_viewed_at timestamptz,
  add column if not exists report_opened    boolean not null default false;

create index if not exists idx_lead_opened on leads (report_viewed_at desc)
  where report_opened;

comment on column leads.report_opened is
  'The business opened the review we sent. The warmest signal in this dataset, '
  'so it is kept on the lead rather than recomputed from report_shares.';

-- backfill from the existing shares
update leads l
   set share_count      = s.n,
       last_shared_at   = s.last_shared,
       report_viewed_at = s.last_viewed,
       report_opened    = s.opened
  from (
    select business_id,
           count(*)                              as n,
           max(created_at)                       as last_shared,
           max(first_viewed_at)                  as last_viewed,
           bool_or(first_viewed_at is not null)  as opened
      from report_shares
     where not revoked
     group by business_id
  ) s
 where s.business_id = l.business_id;

-- ---------------------------------------------------------------------------
-- one dialling day per business
-- ---------------------------------------------------------------------------
create unique index if not exists idx_queue_biz_unique on call_queue (business_id);

-- ---------------------------------------------------------------------------
-- keep the rollup current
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

  update public.leads
     set last_touch_at  = now(),
         share_count    = share_count + 1,
         last_shared_at = now(),
         status = case when status = 'new' then 'attempted'::public.lead_status
                       else status end,
         assigned_to = coalesce(assigned_to, v_agent)
   where business_id = p_business_id;

  return jsonb_build_object('ok', true, 'token', p_token);
end;
$$;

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
         first_viewed_at = coalesce(first_viewed_at, now()),
         last_viewed_at  = now()
   where token = p_token;

  update public.leads
     set report_opened    = true,
         report_viewed_at = now()
   where business_id = v_share.business_id;

  if v_share.first_viewed_at is null then
    insert into public.activities (business_id, kind, channel, direction, body, meta)
    values (v_share.business_id, 'report_opened', 'whatsapp', 'in',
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
-- v_lead: no CTEs, every join on a unique key so it can be optimised away
-- ---------------------------------------------------------------------------
drop view if exists v_lead;
create view v_lead
  with (security_invoker = on)
as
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

  l.snoozed_until,
  l.snooze_reason,
  (l.snoozed_until is not null and l.snoozed_until > now()) as snoozed,

  coalesce(l.share_count, 0)               as share_count,
  l.last_shared_at,
  l.report_viewed_at,
  coalesce(l.report_opened, false)         as report_opened,

  q.day                                    as queue_day,
  q.done                                   as queue_done,
  q.position                               as queue_position,
  q.talking_point,

  (dnc.phone is not null)                  as phone_suppressed
from businesses b
left join reports       r   on r.business_id  = b.id
left join audits        a   on a.business_id  = b.id
left join outreach_seed os  on os.business_id = b.id
left join leads         l   on l.business_id  = b.id
left join call_queue    q   on q.business_id  = b.id
left join do_not_call   dnc on dnc.phone      = b.phone;

comment on view v_lead is
  'One row per business. Every join is on a unique key so Postgres can drop the '
  'unused ones, which is what keeps an exact count over 230,033 rows affordable. '
  'Two kinds of do-not-contact: do_not_call is a removal request, permanent and '
  'immediate; snoozed is a cooling-off period that expires on its own.';

grant select on v_lead to authenticated;

-- ---------------------------------------------------------------------------
drop view if exists v_dashboard_counts;
create view v_dashboard_counts
  with (security_invoker = on)
as
select
  s.businesses_total, s.with_phone, s.with_mobile, s.with_email,
  s.email_from_web, s.with_whatsapp, s.with_instagram, s.with_linkedin,
  s.with_website, s.reports_total, s.candidates_total, s.crawled_total,
  s.reportable_phone, s.weak_sites, s.refreshed_at,

  (select count(*) from leads where status <> 'new')               as leads_touched,
  (select count(*) from leads where status = 'won')                as leads_won,
  (select count(*) from leads where status = 'interested')         as leads_interested,
  (select count(*) from leads where status = 'callback')           as leads_callback,
  (select count(*) from leads
    where snoozed_until is not null and snoozed_until > now())      as leads_snoozed,
  (select count(*) from leads
    where snoozed_until is not null and snoozed_until > now()
      and snoozed_until < now() + interval '7 days')                as waking_this_week,
  (select count(*) from do_not_call)                               as dnc_total,
  (select coalesce(sum(share_count), 0) from leads)                as shares_total,
  (select count(*) from leads where report_opened)                 as shares_opened,
  (select count(*) from calls)                                     as calls_total,
  (select count(*) from calls
    where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata'))
                                                                   as calls_today,
  (select count(*) from activities
    where kind = 'whatsapp'
      and at >= date_trunc('day', now() at time zone 'Asia/Kolkata'))
                                                                   as whatsapp_today,
  (select count(*) from call_queue where not done)                 as queue_open,
  (select coalesce(sum(amount), 0) from deals where stage = 'won') as revenue_won
from stats_snapshot s
where s.id = 1;

grant select on v_dashboard_counts to authenticated;

analyze leads;
analyze call_queue;
