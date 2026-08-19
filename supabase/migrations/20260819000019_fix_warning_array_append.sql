-- dial_precheck() raised on any landline:
--
--   malformed array literal: "Landline: likely a switchboard rather than the owner."
--
-- `text[] || <literal>` is ambiguous. Postgres has both anyarray || anyelement
-- and anyarray || anyarray, and an unadorned string literal is of type unknown,
-- so it resolves to the array form and tries to parse the sentence as an array
-- literal. The other warnings in this function are built with format(), which
-- returns a typed text, which is why only this one line failed.
--
-- Latent since the function was written: it only fires for phone_kind =
-- 'landline', which is 11,422 of 230,033 businesses — so most calls worked and
-- the precheck blew up on a minority. Every append is now explicitly ::text.

create or replace function public.dial_precheck(p_business_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz          record;
  v_cap          integer;
  v_today        integer;
  v_dnc          boolean;
  v_lead_dnc     boolean;
  v_attempts     integer;
  v_max_attempts integer;
  v_snoozed      timestamptz;
  v_window       jsonb;
  v_local_time   time;
  v_warnings     text[] := '{}'::text[];
begin
  select id, name, phone, phone_kind, city
    into v_biz
    from public.businesses
   where id = p_business_id;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'no_such_business');
  end if;

  if v_biz.phone is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_phone',
      'detail', 'This business has no parseable phone number.');
  end if;

  select exists (select 1 from public.do_not_call where phone = v_biz.phone)
    into v_dnc;
  select coalesce(do_not_call, false), coalesce(attempts, 0), snoozed_until
    into v_lead_dnc, v_attempts, v_snoozed
    from public.leads where business_id = p_business_id;

  if v_dnc or coalesce(v_lead_dnc, false) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'do_not_call',
      'detail', 'This business asked to be removed.');
  end if;

  select (value #>> '{}')::integer into v_cap
    from public.app_settings where key = 'daily_call_cap';
  select count(*) into v_today
    from public.calls
   where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata');

  if v_cap is not null and v_today >= v_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap_reached',
      'detail', format('%s calls already placed today (cap %s).', v_today, v_cap));
  end if;

  if v_snoozed is not null and v_snoozed > now() then
    v_warnings := v_warnings || format(
      'They said no recently. Cooling off until %s.',
      to_char(v_snoozed at time zone 'Asia/Kolkata', 'DD Mon YYYY'))::text;
  end if;

  select (value #>> '{}')::integer into v_max_attempts
    from public.app_settings where key = 'max_attempts';
  if v_max_attempts is not null and coalesce(v_attempts, 0) >= v_max_attempts then
    v_warnings := v_warnings || format('Already attempted %s times.', v_attempts)::text;
  end if;

  select value into v_window from public.app_settings where key = 'call_window';
  if v_window is not null then
    v_local_time := (now() at time zone coalesce(v_window ->> 'tz', 'Asia/Kolkata'))::time;
    if v_local_time < (v_window ->> 'start')::time
       or v_local_time > (v_window ->> 'end')::time then
      v_warnings := v_warnings || format(
        'Outside the %s-%s calling window.',
        v_window ->> 'start', v_window ->> 'end')::text;
    end if;
  end if;

  if v_biz.phone_kind = 'landline' then
    v_warnings := v_warnings
      || 'Landline: likely a switchboard rather than the owner.'::text;
  end if;

  return jsonb_build_object(
    'allowed',      true,
    'phone',        v_biz.phone,
    'name',         v_biz.name,
    'city',         v_biz.city,
    'phone_kind',   v_biz.phone_kind,
    'attempts',     coalesce(v_attempts, 0),
    'calls_today',  v_today,
    'daily_cap',    v_cap,
    'snoozed_until', v_snoozed,
    'warnings',     to_jsonb(v_warnings));
end;
$$;

grant execute on function public.dial_precheck(bigint) to authenticated;
