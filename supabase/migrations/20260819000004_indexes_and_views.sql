-- Indexes and the single view the UI filters against.

-- ---------------------------------------------------------------------------
-- businesses
-- ---------------------------------------------------------------------------
create index if not exists idx_biz_city        on businesses (city);
create index if not exists idx_biz_state       on businesses (state);
create index if not exists idx_biz_category    on businesses (category);
create index if not exists idx_biz_family      on businesses (family);
create index if not exists idx_biz_domain      on businesses (domain);
create index if not exists idx_biz_phone       on businesses (phone);
create index if not exists idx_biz_reviews     on businesses (reviews desc nulls last);
create index if not exists idx_biz_rating      on businesses (rating desc nulls last);
create index if not exists idx_biz_has_website on businesses (has_website);
create index if not exists idx_biz_source      on businesses (source);
create index if not exists idx_biz_chain       on businesses (chain_size);

-- Channel filters ("has a phone and an instagram") reduce to one bitmask test.
create index if not exists idx_biz_channel_mask on businesses (channel_mask);

-- Fuzzy name search. trigram rather than tsvector because these are business
-- names, not prose: 'ncollection' should find 'Ncollections shoes'.
create index if not exists idx_biz_name_trgm
  on businesses using gin (name_norm gin_trgm_ops);

-- Covers the default list ordering within a city.
create index if not exists idx_biz_city_reviews
  on businesses (city, reviews desc nulls last);

-- ---------------------------------------------------------------------------
-- audits / reports / call_sheet / web_facts
-- ---------------------------------------------------------------------------
create index if not exists idx_audit_score    on audits (score);
create index if not exists idx_audit_crit     on audits (criticality);
create index if not exists idx_audit_status   on audits (status);
create index if not exists idx_audit_https    on audits (https);

create index if not exists idx_rep_cap        on reports (capability_score);
create index if not exists idx_rep_band       on reports (band);
create index if not exists idx_rep_topgap     on reports (top_gap);
create index if not exists idx_rep_verdict    on reports (site_verdict);
create index if not exists idx_rep_critgaps   on reports (critical_gaps desc);

create index if not exists idx_cs_verdict     on call_sheet (site_verdict);
create index if not exists idx_cs_hasreport   on call_sheet (has_report);
create index if not exists idx_cs_score       on call_sheet (score);

create index if not exists idx_web_biz        on web_facts (business_id);
create index if not exists idx_web_emails     on web_facts using gin (emails);

-- ---------------------------------------------------------------------------
-- operational
-- ---------------------------------------------------------------------------
create index if not exists idx_lead_status    on leads (status);
create index if not exists idx_lead_assigned  on leads (assigned_to);
create index if not exists idx_lead_next      on leads (next_action_at) where next_action_at is not null;
create index if not exists idx_lead_lastcall  on leads (last_called_at desc nulls last);
create index if not exists idx_lead_priority  on leads (priority desc);
create index if not exists idx_lead_dnc       on leads (do_not_call) where do_not_call;
create index if not exists idx_lead_tags      on leads using gin (tags);
create index if not exists idx_lead_locked    on leads (locked_at) where locked_by is not null;

create index if not exists idx_act_biz_at     on activities (business_id, at desc);
create index if not exists idx_act_at         on activities (at desc);
create index if not exists idx_act_kind       on activities (kind);
create index if not exists idx_act_actor      on activities (actor);

create index if not exists idx_calls_biz      on calls (business_id);
create index if not exists idx_calls_started  on calls (started_at desc);
create index if not exists idx_calls_status   on calls (status);
create index if not exists idx_calls_outcome  on calls (outcome);
create index if not exists idx_calls_agent    on calls (agent_id, started_at desc);

create index if not exists idx_queue_day      on call_queue (day, position);
create index if not exists idx_queue_biz      on call_queue (business_id);
create index if not exists idx_queue_open     on call_queue (day) where not done;

create index if not exists idx_deals_biz      on deals (business_id);
create index if not exists idx_deals_stage    on deals (stage);
create index if not exists idx_meet_biz       on meetings (business_id);
create index if not exists idx_meet_sched     on meetings (scheduled_at);
create index if not exists idx_tasks_due      on tasks (due_at) where not done;
create index if not exists idx_dnc_phone      on do_not_call (phone);
create index if not exists idx_dnc_biz        on do_not_call (business_id);

-- ---------------------------------------------------------------------------
-- v_lead — the one surface the UI filters and sorts against
-- ---------------------------------------------------------------------------
-- Flat by design: every column the UI can filter on is a plain column of a base
-- table with an index behind it, so the planner can push predicates down
-- instead of materialising 230,033 joined rows.
--
-- security_invoker means RLS on the base tables applies as the calling user
-- rather than as the view owner. Without it the view would be a hole straight
-- through every policy in the next migration.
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
  a.issue_count                           as audit_issues,
  a.critical                              as audit_critical,
  a.https,
  a.no_viewport,
  a.no_schema,
  a.no_h1,
  a.missing_security_headers,

  os.priority                             as seed_priority,
  os.tier                                 as seed_tier,
  os.suggested_package,

  coalesce(l.status, 'new'::lead_status)   as status,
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

  q.day                                    as queue_day,
  q.done                                   as queue_done,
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
  'Denormalised lead surface. has_report is the filter behind "how many of these '
  'do we have a report for": 7,449 of 230,033.';

-- ---------------------------------------------------------------------------
-- v_dashboard_counts — the headline numbers, in one round trip
-- ---------------------------------------------------------------------------
drop view if exists v_dashboard_counts;
create view v_dashboard_counts
  with (security_invoker = on)
as
select
  (select count(*) from businesses)                                as businesses_total,
  (select count(*) from businesses where phone is not null)        as with_phone,
  (select count(*) from businesses where phone_kind = 'mobile')    as with_mobile,
  (select count(*) from businesses where email is not null)        as with_email,
  (select count(*) from businesses where whatsapp is not null)     as with_whatsapp,
  (select count(*) from businesses where has_website)              as with_website,
  (select count(*) from reports)                                   as reports_total,
  (select count(*) from call_sheet)                                as candidates_total,
  (select count(*) from web_facts)                                 as crawled_total,
  (select count(*) from leads where status <> 'new')               as leads_touched,
  (select count(*) from leads where status = 'won')                as leads_won,
  (select count(*) from leads where status = 'interested')         as leads_interested,
  (select count(*) from leads where status = 'callback')           as leads_callback,
  (select count(*) from do_not_call)                               as dnc_total,
  (select count(*) from calls)                                     as calls_total,
  (select count(*) from calls
    where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata'))
                                                                   as calls_today,
  (select count(*) from call_queue where not done)                 as queue_open,
  (select coalesce(sum(amount), 0) from deals where stage = 'won') as revenue_won;
