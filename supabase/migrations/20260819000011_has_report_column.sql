-- Make "does this business have a report" an indexed column.
--
-- It is the single most-used filter in the app — it is the answer to "how many
-- of all this data do we actually have a report for" — but as a view expression
-- (r.business_id is not null) it could not be indexed, so every count had to
-- evaluate the join across 230,033 rows. That was 2,306 ms for one number.
--
-- It is derived data, and duplicating derived data is a real cost: it can drift.
-- The mitigation is that the ETL owns both sides. It sets this column from the
-- same report index it builds the `reports` table from, in the same run, and
-- etl/verify.py asserts the two agree.

alter table businesses
  add column if not exists has_report boolean not null default false;

create index if not exists idx_biz_has_report on businesses (has_report) where has_report;

-- One-time backfill for the data already loaded.
update businesses b
   set has_report = true
 where not b.has_report
   and exists (select 1 from reports r where r.business_id = b.id);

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

  b.has_report,                            -- indexed column, not a join test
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

  (dnc.phone is not null)                  as phone_suppressed
from businesses b
left join reports       r   on r.business_id  = b.id
left join audits        a   on a.business_id  = b.id
left join outreach_seed os  on os.business_id = b.id
left join leads         l   on l.business_id  = b.id
left join queue         q   on q.business_id  = b.id
left join do_not_call   dnc on dnc.phone      = b.phone;

comment on view v_lead is
  'Denormalised lead surface, exactly one row per business. has_report is an '
  'indexed column on businesses maintained by the ETL: 7,449 of 230,033.';

grant select on v_lead to authenticated;

analyze businesses;

-- The backfill rewrote 7,449 rows, leaving dead tuples behind. VACUUM cannot run
-- inside a transaction and migrations are applied transactionally, so the space
-- is reclaimed by the next `npm run db:load`, which vacuums every imported table.
