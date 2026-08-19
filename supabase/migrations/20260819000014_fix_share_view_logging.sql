-- Use the new enum value. Separate from the ALTER TYPE on purpose: Postgres
-- refuses to use a newly added enum value in the same transaction that added it,
-- and the migration runner applies each file in its own transaction.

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

  -- First open only. Every later refresh would bury the timeline, and the
  -- interesting fact is that they looked at all.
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

grant execute on function public.record_share_view(text) to authenticated;
