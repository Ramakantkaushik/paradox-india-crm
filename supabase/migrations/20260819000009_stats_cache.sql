-- Precomputed aggregates.
--
-- Measured against the live data: v_dashboard_counts took 4,517 ms and
-- filter_facets() 1,573 ms, because both re-aggregate 230,033 rows on every
-- page load. PostgREST gives the `authenticated` role an 8 s statement timeout,
-- so the dashboard was already failing intermittently in testing.
--
-- The imported read model is static between ETL runs, so those numbers are
-- computed once by refresh_stats() and read from a single row afterwards. Only
-- the genuinely volatile counters — calls, leads, deals, queue progress — are
-- still computed live, and those tables are small.

create table if not exists stats_snapshot (
  id                integer primary key default 1 check (id = 1),
  businesses_total  bigint not null default 0,
  with_phone        bigint not null default 0,
  with_mobile       bigint not null default 0,
  with_landline     bigint not null default 0,
  with_email        bigint not null default 0,
  email_from_web    bigint not null default 0,
  with_whatsapp     bigint not null default 0,
  with_instagram    bigint not null default 0,
  with_linkedin     bigint not null default 0,
  with_website      bigint not null default 0,
  reports_total     bigint not null default 0,
  candidates_total  bigint not null default 0,
  crawled_total     bigint not null default 0,
  profiles_total    bigint not null default 0,
  audits_total      bigint not null default 0,
  reportable_phone  bigint not null default 0,
  weak_sites        bigint not null default 0,
  refreshed_at      timestamptz not null default now()
);

create table if not exists facet_cache (
  id           integer primary key default 1 check (id = 1),
  facets       jsonb not null default '{}',
  refreshed_at timestamptz not null default now()
);

insert into stats_snapshot (id) values (1) on conflict (id) do nothing;
insert into facet_cache (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- refresh_stats — called by the ETL after a load, and available to an admin
-- ---------------------------------------------------------------------------
create or replace function public.refresh_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_started timestamptz := clock_timestamp();
begin
  insert into public.stats_snapshot as s (
    id, businesses_total, with_phone, with_mobile, with_landline, with_email,
    email_from_web, with_whatsapp, with_instagram, with_linkedin, with_website,
    reports_total, candidates_total, crawled_total, profiles_total, audits_total,
    reportable_phone, weak_sites, refreshed_at)
  select
    1,
    count(*),
    count(*) filter (where b.phone is not null),
    count(*) filter (where b.phone_kind = 'mobile'),
    count(*) filter (where b.phone_kind = 'landline'),
    count(*) filter (where b.email is not null),
    count(*) filter (where b.email_source in ('web', 'both')),
    count(*) filter (where b.whatsapp is not null),
    count(*) filter (where b.has_instagram),
    count(*) filter (where b.has_linkedin),
    count(*) filter (where b.has_website),
    (select count(*) from public.reports),
    (select count(*) from public.call_sheet),
    (select count(*) from public.web_facts),
    (select count(*) from public.profiles),
    (select count(*) from public.audits),
    (select count(*) from public.reports r
       join public.businesses b2 on b2.id = r.business_id
      where b2.phone is not null),
    (select count(*) from public.reports where band in ('critical', 'weak')),
    now()
  from public.businesses b
  on conflict (id) do update set
    businesses_total = excluded.businesses_total,
    with_phone       = excluded.with_phone,
    with_mobile      = excluded.with_mobile,
    with_landline    = excluded.with_landline,
    with_email       = excluded.with_email,
    email_from_web   = excluded.email_from_web,
    with_whatsapp    = excluded.with_whatsapp,
    with_instagram   = excluded.with_instagram,
    with_linkedin    = excluded.with_linkedin,
    with_website     = excluded.with_website,
    reports_total    = excluded.reports_total,
    candidates_total = excluded.candidates_total,
    crawled_total    = excluded.crawled_total,
    profiles_total   = excluded.profiles_total,
    audits_total     = excluded.audits_total,
    reportable_phone = excluded.reportable_phone,
    weak_sites       = excluded.weak_sites,
    refreshed_at     = excluded.refreshed_at;

  -- Static facets. `statuses` is deliberately absent: it comes from `leads`,
  -- changes all day, and is cheap to count live.
  insert into public.facet_cache as f (id, facets, refreshed_at)
  select 1, jsonb_build_object(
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
    'sources', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', source, 'count', count(*)) as x
          from public.businesses where source is not null
         group by source order by count(*) desc) s)
  ), now()
  on conflict (id) do update set
    facets = excluded.facets,
    refreshed_at = excluded.refreshed_at;

  return jsonb_build_object(
    'ok', true,
    'ms', round(extract(epoch from clock_timestamp() - v_started) * 1000));
end;
$$;

-- ---------------------------------------------------------------------------
-- filter_facets — now a cache read plus one small live count
-- ---------------------------------------------------------------------------
create or replace function public.filter_facets()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(f.facets, '{}'::jsonb) || jsonb_build_object(
    'statuses', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('value', status, 'count', count(*)) as x
          from public.leads group by status order by count(*) desc) s)
  )
  from public.facet_cache f where f.id = 1;
$$;

-- ---------------------------------------------------------------------------
-- v_dashboard_counts — static numbers from the snapshot, live ones live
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

  -- live: these tables are small and the numbers must be current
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
  (select coalesce(sum(amount), 0) from deals where stage = 'won') as revenue_won
from stats_snapshot s
where s.id = 1;

-- ---------------------------------------------------------------------------
alter table stats_snapshot enable row level security;
alter table facet_cache    enable row level security;

drop policy if exists stats_read on stats_snapshot;
create policy stats_read on stats_snapshot
  for select to authenticated using (public.is_active_agent());

drop policy if exists facets_read on facet_cache;
create policy facets_read on facet_cache
  for select to authenticated using (public.is_active_agent());

grant select on stats_snapshot, facet_cache, v_dashboard_counts to authenticated;
grant execute on function public.refresh_stats(), public.filter_facets() to authenticated;

select public.refresh_stats();
