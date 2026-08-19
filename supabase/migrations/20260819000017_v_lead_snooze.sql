-- Expose the cooling-off state so lists can hide sleeping leads and the lead
-- page can say why.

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

  -- Cooling off after a soft no. Distinct from do_not_call: this one ends by
  -- itself and the lead comes back.
  l.snoozed_until,
  l.snooze_reason,
  (l.snoozed_until is not null and l.snoozed_until > now()) as snoozed,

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
  'Denormalised lead surface, one row per business. Two different kinds of "do '
  'not contact": do_not_call is a removal request, permanent and immediate; '
  'snoozed is a cooling-off period after a soft no, which expires on its own.';

grant select on v_lead to authenticated;

-- ---------------------------------------------------------------------------
-- dashboard: sleeping leads, and how many wake up soon
-- ---------------------------------------------------------------------------
drop view if exists v_dashboard_counts;
create view v_dashboard_counts
  with (security_invoker = on)
as
select
  s.businesses_total,
  s.with_phone,
  s.with_mobile,
  s.with_email,
  s.email_from_web,
  s.with_whatsapp,
  s.with_instagram,
  s.with_linkedin,
  s.with_website,
  s.reports_total,
  s.candidates_total,
  s.crawled_total,
  s.reportable_phone,
  s.weak_sites,
  s.refreshed_at,

  (select count(*) from leads where status <> 'new')               as leads_touched,
  (select count(*) from leads where status = 'won')                as leads_won,
  (select count(*) from leads where status = 'interested')         as leads_interested,
  (select count(*) from leads where status = 'callback')           as leads_callback,
  (select count(*) from leads
    where snoozed_until is not null and snoozed_until > now())      as leads_snoozed,
  (select count(*) from leads
    where snoozed_until is not null
      and snoozed_until > now()
      and snoozed_until < now() + interval '7 days')                as waking_this_week,
  (select count(*) from do_not_call)                               as dnc_total,
  (select count(*) from report_shares where not revoked)           as shares_total,
  (select count(*) from report_shares where first_viewed_at is not null)
                                                                   as shares_opened,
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
