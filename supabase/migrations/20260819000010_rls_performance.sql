-- RLS performance.
--
-- Measured, same query, same data:
--     authenticated   6,621 ms
--     service_role      425 ms
--
-- The gap was not the row filtering, it was the helper. Every policy called
-- public.is_active_agent() bare in its USING clause, and Postgres re-evaluated
-- it while walking rows instead of once for the statement. Over 230,033 rows
-- that is 230,033 lookups against `agents` to answer the same question.
--
-- Wrapping the call in a scalar subquery — (select public.is_active_agent()) —
-- makes the planner treat it as an InitPlan: evaluated once, cached, then
-- compared as a constant. Same authorisation decision, one evaluation.
--
-- This mattered beyond speed: the leads page asks for an exact count, and at
-- 6.6 s it was close enough to the role's 8 s statement timeout to fail
-- intermittently, which reads to the operator as "the number is sometimes zero".

-- ---------------------------------------------------------------------------
-- imported read model
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'businesses', 'audits', 'reports', 'call_sheet',
    'web_facts', 'profiles', 'outreach_seed']
  loop
    execute format('drop policy if exists %s_read on public.%I', t, t);
    execute format(
      'create policy %s_read on public.%I
         for select to authenticated
         using ((select public.is_active_agent()))', t, t);
  end loop;
end $$;

drop policy if exists stats_read on stats_snapshot;
create policy stats_read on stats_snapshot
  for select to authenticated using ((select public.is_active_agent()));

drop policy if exists facets_read on facet_cache;
create policy facets_read on facet_cache
  for select to authenticated using ((select public.is_active_agent()));

-- ---------------------------------------------------------------------------
-- operational tables
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'leads', 'calls', 'call_queue', 'meetings', 'deals', 'tasks', 'do_not_call']
  loop
    execute format('drop policy if exists %s_rw on public.%I', t, t);
    execute format(
      'create policy %s_rw on public.%I
         for all to authenticated
         using ((select public.is_active_agent()))
         with check ((select public.is_active_agent()))', t, t);
  end loop;
end $$;

-- activities stay append-only
drop policy if exists activities_read on activities;
create policy activities_read on activities
  for select to authenticated using ((select public.is_active_agent()));

drop policy if exists activities_insert on activities;
create policy activities_insert on activities
  for insert to authenticated with check ((select public.is_active_agent()));

-- ---------------------------------------------------------------------------
-- agents, saved views, settings
-- ---------------------------------------------------------------------------
drop policy if exists agents_update_self on agents;
create policy agents_update_self on agents
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists agents_admin_insert on agents;
create policy agents_admin_insert on agents
  for insert to authenticated with check ((select public.is_admin()));

drop policy if exists saved_views_read on saved_views;
create policy saved_views_read on saved_views
  for select to authenticated
  using (owner = (select auth.uid()) or is_shared);

drop policy if exists saved_views_write on saved_views;
create policy saved_views_write on saved_views
  for all to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

drop policy if exists app_settings_read on app_settings;
create policy app_settings_read on app_settings
  for select to authenticated using ((select public.is_active_agent()));

drop policy if exists app_settings_write on app_settings;
create policy app_settings_write on app_settings
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- storage
drop policy if exists reports_read on storage.objects;
create policy reports_read on storage.objects
  for select to authenticated
  using (bucket_id = 'reports' and (select public.is_active_agent()));
