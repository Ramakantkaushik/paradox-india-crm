-- Two corrections to make v_lead safe and filterable from the client.
--
-- 1. PostgREST has no bitwise operator, so `channel_mask & 4 > 0` cannot be
--    expressed as a query parameter. The mask stays as the compact storage
--    form and these generated columns expose it as something filterable.
--    Nine booleans cost about 2 MB across 230,033 rows.
--
-- 2. v_lead joined call_queue directly. call_queue is unique on (day,
--    business_id), not on business_id, so the day a business is queued twice
--    it would appear twice in every list and every count. It happens not to
--    today, which is exactly the kind of bug that surfaces later as
--    "the numbers are slightly wrong".

alter table businesses
  add column if not exists has_phone     boolean generated always as ((channel_mask &   1) > 0) stored,
  add column if not exists has_whatsapp  boolean generated always as ((channel_mask &   2) > 0) stored,
  add column if not exists has_email     boolean generated always as ((channel_mask &   4) > 0) stored,
  add column if not exists has_instagram boolean generated always as ((channel_mask &   8) > 0) stored,
  add column if not exists has_facebook  boolean generated always as ((channel_mask &  16) > 0) stored,
  add column if not exists has_linkedin  boolean generated always as ((channel_mask &  32) > 0) stored,
  add column if not exists has_twitter   boolean generated always as ((channel_mask &  64) > 0) stored,
  add column if not exists has_maps      boolean generated always as ((channel_mask & 128) > 0) stored;

-- Partial indexes: each only covers the rows where the channel exists, which is
-- the minority for every channel except phone, so they stay small.
create index if not exists idx_biz_has_whatsapp  on businesses (id) where has_whatsapp;
create index if not exists idx_biz_has_email     on businesses (id) where has_email;
create index if not exists idx_biz_has_instagram on businesses (id) where has_instagram;
create index if not exists idx_biz_has_linkedin  on businesses (id) where has_linkedin;
create index if not exists idx_biz_has_facebook  on businesses (id) where has_facebook;

-- ---------------------------------------------------------------------------
drop view if exists v_lead;
create view v_lead
  with (security_invoker = on)
as
with queue as (
  -- One row per business: the earliest day it is still due on, else its last.
  select distinct on (business_id)
         business_id, day, done, talking_point, position
    from call_queue
   order by business_id, done asc, day asc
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

  (r.business_id is not null)             as has_report,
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

  a.score                                 as audit_score,
  a.criticality                           as audit_criticality,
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

  (dnc.phone is not null)                  as phone_suppressed
from businesses b
left join reports       r   on r.business_id  = b.id
left join audits        a   on a.business_id  = b.id
left join outreach_seed os  on os.business_id = b.id
left join leads         l   on l.business_id  = b.id
left join queue         q   on q.business_id  = b.id
left join do_not_call   dnc on dnc.phone      = b.phone;

comment on view v_lead is
  'Denormalised lead surface, exactly one row per business. has_report is the '
  'filter behind "how many of these do we have a report for": 7,449 of 230,033.';

grant select on v_lead to authenticated;

analyze businesses;
