-- Row level security.
--
-- Shape of the rules: this is an internal tool for a small calling team, so any
-- signed-in agent may read the whole prospect universe. What is restricted is
-- writing. The imported tables have no write policy at all, which makes them
-- read-only to every client key; only the ETL, which connects as the table
-- owner and therefore bypasses RLS, can replace them.
--
-- `anon` gets nothing anywhere. There is no public surface to this app, and the
-- reports themselves are marked noindex and promise the recipient their data is
-- not shared.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agents
     where id = auth.uid() and role = 'admin' and is_active
  );
$$;

create or replace function public.is_active_agent()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agents where id = auth.uid() and is_active
  );
$$;

-- ---------------------------------------------------------------------------
alter table agents        enable row level security;
alter table businesses    enable row level security;
alter table audits        enable row level security;
alter table reports       enable row level security;
alter table call_sheet    enable row level security;
alter table web_facts     enable row level security;
alter table profiles      enable row level security;
alter table outreach_seed enable row level security;
alter table leads         enable row level security;
alter table activities    enable row level security;
alter table calls         enable row level security;
alter table call_queue    enable row level security;
alter table meetings      enable row level security;
alter table deals         enable row level security;
alter table tasks         enable row level security;
alter table do_not_call   enable row level security;
alter table saved_views   enable row level security;
alter table app_settings  enable row level security;

-- ---------------------------------------------------------------------------
-- agents
-- ---------------------------------------------------------------------------
drop policy if exists agents_read on agents;
create policy agents_read on agents
  for select to authenticated using (true);

drop policy if exists agents_update_self on agents;
create policy agents_update_self on agents
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

drop policy if exists agents_admin_insert on agents;
create policy agents_admin_insert on agents
  for insert to authenticated with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- imported read model: select only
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
         for select to authenticated using (public.is_active_agent())', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- operational tables: agents may read and write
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
         using (public.is_active_agent())
         with check (public.is_active_agent())', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- activities: append-only
-- ---------------------------------------------------------------------------
-- Insert and read, never update or delete. The record of what was said to a
-- business should outlive any later correction of that business's status.
drop policy if exists activities_read on activities;
create policy activities_read on activities
  for select to authenticated using (public.is_active_agent());

drop policy if exists activities_insert on activities;
create policy activities_insert on activities
  for insert to authenticated with check (public.is_active_agent());

-- ---------------------------------------------------------------------------
-- saved_views: own views, plus anything shared
-- ---------------------------------------------------------------------------
drop policy if exists saved_views_read on saved_views;
create policy saved_views_read on saved_views
  for select to authenticated
  using (owner = auth.uid() or is_shared);

drop policy if exists saved_views_write on saved_views;
create policy saved_views_write on saved_views
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

-- ---------------------------------------------------------------------------
-- app_settings: everyone reads, admin writes
-- ---------------------------------------------------------------------------
-- The daily call cap lives here, so it is not something an agent can raise for
-- themselves.
drop policy if exists app_settings_read on app_settings;
create policy app_settings_read on app_settings
  for select to authenticated using (public.is_active_agent());

drop policy if exists app_settings_write on app_settings;
create policy app_settings_write on app_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- grants
-- ---------------------------------------------------------------------------
revoke all on schema public from anon;
grant usage on schema public to authenticated;

grant select on businesses, audits, reports, call_sheet,
               web_facts, profiles, outreach_seed, v_lead, v_dashboard_counts
  to authenticated;

grant select, insert, update, delete on
  leads, calls, call_queue, meetings, deals, tasks, do_not_call, saved_views
  to authenticated;
grant select, insert on activities to authenticated;
grant select, update on agents to authenticated;
grant select, update, insert on app_settings to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function
  public.dial_precheck(bigint),
  public.register_call(bigint, text, text, text, text, text, boolean, integer),
  public.set_call_outcome(bigint, public.call_outcome, text, public.lead_status, timestamptz, text),
  public.set_lead_status(bigint, public.lead_status, text),
  public.add_note(bigint, text, public.outreach_channel),
  public.ensure_lead(bigint),
  public.claim_next_in_queue(integer),
  public.release_lead(bigint),
  public.mark_queue_done(bigint, integer),
  public.call_activity(integer),
  public.filter_facets(),
  public.is_admin(),
  public.is_active_agent()
  to authenticated;
