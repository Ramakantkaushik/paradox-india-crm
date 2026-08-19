-- The 'sms' enum values are added by the previous migration, in its own
-- transaction, because this file uses one as a column default.

-- ---------------------------------------------------------------------------
-- Every inbound message is stored, matched or not.
-- ---------------------------------------------------------------------------
-- Unmatched messages are kept deliberately: if someone texts "remove me" from a
-- second number we never had on file, the message is the evidence that they
-- asked. Dropping it because no row joined would be the wrong way to fail.
create table if not exists inbound_messages (
  id           bigserial primary key,
  message_sid  text unique,
  channel      outreach_channel not null default 'sms',
  from_number  text not null,
  to_number    text,
  body         text,
  business_id  bigint references businesses(id) on delete set null,
  matched      boolean not null default false,
  opted_out    boolean not null default false,
  handled      boolean not null default false,
  received_at  timestamptz not null default now()
);

create index if not exists idx_inbound_received on inbound_messages (received_at desc);
create index if not exists idx_inbound_biz      on inbound_messages (business_id);
create index if not exists idx_inbound_unhandled on inbound_messages (received_at desc)
  where not handled;

alter table inbound_messages enable row level security;

drop policy if exists inbound_rw on inbound_messages;
create policy inbound_rw on inbound_messages
  for all to authenticated
  using ((select public.is_active_agent()))
  with check ((select public.is_active_agent()));

grant select, insert, update on inbound_messages to authenticated;
grant usage, select on sequence inbound_messages_id_seq to authenticated;

-- ---------------------------------------------------------------------------
-- handle_inbound_message
-- ---------------------------------------------------------------------------
-- One transaction: store the message, find who sent it, honour an opt-out, and
-- put it on the lead's timeline. Called by the webhook through the service role,
-- because Twilio arrives with no session.
create or replace function public.handle_inbound_message(
  p_message_sid text,
  p_from        text,
  p_to          text,
  p_body        text,
  p_channel     public.outreach_channel default 'sms'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz      bigint;
  v_name     text;
  v_norm     text;
  v_body     text := coalesce(trim(p_body), '');
  v_opt_out  boolean := false;
  v_id       bigint;
begin
  -- Match on the primary number first, then on any number recorded for the
  -- business: the phone column holds one number but phone_all often holds the
  -- several that a listing advertised.
  select id, name into v_biz, v_name
    from public.businesses
   where phone = p_from
   order by id
   limit 1;

  if v_biz is null then
    select id, name into v_biz, v_name
      from public.businesses
     where p_from = any(phone_all)
     order by id
     limit 1;
  end if;

  -- Opt-out detection. Only unambiguous instructions count. "not interested" is
  -- deliberately absent: that is a soft no, it goes to cooling off through the
  -- call outcome, and treating it as a deletion request would throw the lead away.
  v_norm := lower(regexp_replace(v_body, '[^a-zA-Z ]', '', 'g'));
  v_norm := trim(regexp_replace(v_norm, '\s+', ' ', 'g'));

  if v_norm = any (array[
        'stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit',
        'remove', 'optout', 'opt out', 'dnd', 'delete', 'no'])
     or v_norm ~ '\y(remove me|delete my|do not call|dont call|do not contact|dont contact|stop messaging|stop calling|unsubscribe)\y'
  then
    v_opt_out := true;
  end if;

  insert into public.inbound_messages (
    message_sid, channel, from_number, to_number, body,
    business_id, matched, opted_out, handled)
  values (
    p_message_sid, p_channel, p_from, p_to, p_body,
    v_biz, v_biz is not null, v_opt_out, v_opt_out)
  on conflict (message_sid) do update
    set body = excluded.body
  returning id into v_id;

  if v_biz is not null then
    perform public.ensure_lead(v_biz);

    insert into public.activities (business_id, kind, channel, direction, body, meta)
    values (v_biz,
            case when p_channel = 'whatsapp' then 'whatsapp'::public.activity_kind
                 else 'sms'::public.activity_kind end,
            p_channel, 'in',
            v_body,
            jsonb_build_object('message_sid', p_message_sid, 'from', p_from,
                               'opt_out', v_opt_out));

    if v_opt_out then
      update public.leads
         set do_not_call   = true,
             status        = 'dnc',
             last_touch_at = now(),
             snoozed_until = null
       where business_id = v_biz;

      insert into public.do_not_call (phone, business_id, business_name, reason)
      values (p_from, v_biz, v_name,
              format('Replied "%s" to our number', left(v_body, 60)))
      on conflict (phone) do nothing;
    else
      -- A reply that is not an opt-out is a person choosing to talk to us, which
      -- is the best thing that happens in this system. It is surfaced as a
      -- follow-up due now rather than left for someone to notice.
      update public.leads
         set last_touch_at  = now(),
             next_action_at = least(coalesce(next_action_at, now()), now()),
             next_action    = coalesce(next_action, 'They replied — call back'),
             status = case when status in ('new', 'queued', 'attempted')
                           then 'contacted'::public.lead_status else status end
       where business_id = v_biz;
    end if;
  elsif v_opt_out then
    -- Unknown sender asking to be removed: suppress the number itself so it can
    -- never be dialled, even though no business row matched it.
    insert into public.do_not_call (phone, business_name, reason)
    values (p_from, null, format('Replied "%s" from an unmatched number',
                                 left(v_body, 60)))
    on conflict (phone) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'business_id', v_biz,
    'matched', v_biz is not null,
    'opted_out', v_opt_out,
    'name', v_name);
end;
$$;

grant execute on function
  public.handle_inbound_message(text, text, text, text, public.outreach_channel)
  to authenticated;

-- ---------------------------------------------------------------------------
-- dashboard: replies waiting
-- ---------------------------------------------------------------------------
drop view if exists v_dashboard_counts;
create view v_dashboard_counts
  with (security_invoker = on)
as
select
  s.businesses_total, s.with_phone, s.with_mobile, s.with_email,
  s.email_from_web, s.with_whatsapp, s.with_instagram, s.with_linkedin,
  s.with_website, s.reports_total, s.candidates_total, s.crawled_total,
  s.reportable_phone, s.weak_sites, s.refreshed_at,

  (select count(*) from leads where status <> 'new')               as leads_touched,
  (select count(*) from leads where status = 'won')                as leads_won,
  (select count(*) from leads where status = 'interested')         as leads_interested,
  (select count(*) from leads where status = 'callback')           as leads_callback,
  (select count(*) from leads
    where snoozed_until is not null and snoozed_until > now())      as leads_snoozed,
  (select count(*) from leads
    where snoozed_until is not null and snoozed_until > now()
      and snoozed_until < now() + interval '7 days')                as waking_this_week,
  (select count(*) from do_not_call)                               as dnc_total,
  (select coalesce(sum(share_count), 0) from leads)                as shares_total,
  (select count(*) from leads where report_opened)                 as shares_opened,
  (select count(*) from calls)                                     as calls_total,
  (select count(*) from calls
    where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata'))
                                                                   as calls_today,
  (select count(*) from activities
    where kind = 'whatsapp' and direction = 'out'
      and at >= date_trunc('day', now() at time zone 'Asia/Kolkata'))
                                                                   as whatsapp_today,
  (select count(*) from inbound_messages)                          as inbound_total,
  (select count(*) from inbound_messages where not opted_out and not handled)
                                                                   as replies_waiting,
  (select count(*) from inbound_messages where opted_out)          as inbound_optouts,
  (select count(*) from call_queue where not done)                 as queue_open,
  (select coalesce(sum(amount), 0) from deals where stage = 'won') as revenue_won
from stats_snapshot s
where s.id = 1;

grant select on v_dashboard_counts to authenticated;
