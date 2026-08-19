-- Fix the greeting for businesses whose listed name is a sentence.
--
-- The previous logic trimmed at '|' and then at ' - ', which handles
-- 'Dr Vishal Rampuri | SIYASHA - Centre for Advanced Cosmetic Surgery'. It does
-- nothing for a name with no separator at all:
--
--   Hi Axiom India the Global Cell Phone Technology Apple — Ramakant here...
--
-- Truncating mid-name reads worse, not better ('Hi Axiom India the Global'), and
-- there is no reliable way to guess where the brand ends and the description
-- starts. So anything still too long after the honest splits falls back to a
-- neutral greeting; the domain in the next line already tells them we mean them.

create or replace function public.whatsapp_precheck(p_business_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz     record;
  v_number  text;
  v_source  text;
  v_dnc     boolean;
  v_cap     integer;
  v_today   integer;
  v_days    integer;
  v_tmpl    text;
  v_sender  text;
  v_name    text;
begin
  select b.id, b.name, b.city, b.domain, b.website, b.phone, b.phone_kind,
         b.whatsapp, r.top_gap, r.capability_score, r.report_file, r.opener,
         coalesce(l.do_not_call, false) as lead_dnc
    into v_biz
    from public.businesses b
    left join public.reports r on r.business_id = b.id
    left join public.leads   l on l.business_id = b.id
   where b.id = p_business_id;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'no_such_business');
  end if;

  if v_biz.report_file is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_report',
      'detail', 'There is no report to send for this business.');
  end if;

  select exists (select 1 from public.do_not_call d where d.phone = v_biz.phone)
    into v_dnc;
  if v_dnc or v_biz.lead_dnc then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'do_not_call',
      'detail', 'This business asked to be removed.');
  end if;

  if v_biz.whatsapp is not null then
    v_number := v_biz.whatsapp;
    v_source := 'whatsapp_field';
  elsif v_biz.phone_kind = 'mobile' then
    v_number := v_biz.phone;
    v_source := 'mobile_phone';
  else
    return jsonb_build_object(
      'allowed', false,
      'reason', 'no_whatsapp_number',
      'detail', 'No WhatsApp number, and the phone on file is not a mobile.');
  end if;

  select (value #>> '{}')::integer into v_cap
    from public.app_settings where key = 'whatsapp_daily_cap';
  select count(*) into v_today
    from public.activities
   where kind = 'whatsapp'
     and at >= date_trunc('day', now() at time zone 'Asia/Kolkata');

  if v_cap is not null and v_today >= v_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap_reached',
      'detail', format('%s WhatsApp messages already sent today (cap %s).',
                       v_today, v_cap));
  end if;

  select (value #>> '{}')::integer into v_days
    from public.app_settings where key = 'share_link_days';
  select (value #>> '{}') into v_tmpl
    from public.app_settings where key = 'whatsapp_template';
  select (value #>> '{}') into v_sender
    from public.app_settings where key = 'sender_name';

  -- Drop the marketing tail after '|', then after ' - '.
  v_name := trim(split_part(coalesce(v_biz.name, ''), '|', 1));
  if length(v_name) > 36 then
    v_name := trim(split_part(v_name, ' - ', 1));
  end if;
  -- Still a mouthful, or empty: greet neutrally rather than awkwardly.
  if v_name = '' or length(v_name) > 36 then
    v_name := 'there';
  end if;

  return jsonb_build_object(
    'allowed',      true,
    'number',       v_number,
    'number_source', v_source,
    'name',         v_name,
    'full_name',    v_biz.name,
    'city',         v_biz.city,
    'domain',       coalesce(v_biz.domain, v_biz.website),
    'top_gap',      lower(coalesce(v_biz.top_gap, 'a few things worth fixing')),
    'score',        v_biz.capability_score,
    'report_file',  v_biz.report_file,
    'template',     v_tmpl,
    'sender',       coalesce(v_sender, 'The Paradox'),
    'share_days',   coalesce(v_days, 14),
    'sent_today',   v_today,
    'daily_cap',    v_cap);
end;
$$;

grant execute on function public.whatsapp_precheck(bigint) to authenticated;
