-- Storage bucket for the 7,449 generated report pages.
--
-- The HTML lives here rather than in a table: 107 MB of markup would take most
-- of a free-tier database, and it is static content that only ever gets served
-- whole. reports.storage_path points at the object.
--
-- The bucket is private. Every report page carries noindex and tells the
-- recipient their data was not shared, so it must not be world-readable; the app
-- serves it to signed-in agents through a short-lived signed URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reports', 'reports', false, 5242880, array['text/html'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = 5242880,
      allowed_mime_types = array['text/html'];

drop policy if exists reports_read on storage.objects;
create policy reports_read on storage.objects
  for select to authenticated
  using (bucket_id = 'reports' and public.is_active_agent());

-- Uploads come from the ETL using the service role, which bypasses RLS. No
-- client-side write policy is defined, so no agent can replace a report with
-- something the business never agreed to receive.
