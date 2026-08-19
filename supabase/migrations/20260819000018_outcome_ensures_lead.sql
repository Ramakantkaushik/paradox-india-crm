-- set_call_outcome() updated `leads` without making sure the row existed.
--
-- In the normal flow it does: register_call() calls ensure_lead() before the
-- call is placed. But the function is reachable by other routes — a call row
-- written by the Twilio status webhook, or any call logged outside that path —
-- and then the UPDATE matched zero rows. The function still returned
-- {ok: true, snoozed_until: ...} while silently recording nothing: no status
-- change, no cooling-off period, no disposition on the lead.
--
-- Failing quietly in the direction of "we did not record that they said no" is
-- the worst available failure here, because the next thing that happens is
-- someone gets called again.

create or replace function public.set_call_outcome(
  p_call_id        bigint,
  p_outcome        public.call_outcome,
  p_notes          text default null,
  p_status         public.lead_status default null,
  p_next_action_at timestamptz default null,
  p_next_action    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz     bigint;
  v_phone   text;
  v_name    text;
  v_status  public.lead_status;
  v_agent   uuid := auth.uid();
  v_cool    integer;
  v_snooze  timestamptz;
  v_rows    integer;
begin
  update public.calls
     set outcome = p_outcome,
         notes   = coalesce(p_notes, notes)
   where id = p_call_id
  returning business_id into v_biz;

  if v_biz is null then
    return jsonb_build_object('ok', false, 'reason', 'no_such_call');
  end if;

  -- The lead row is the thing this function exists to move. Do not assume it.
  perform public.ensure_lead(v_biz);

  v_status := coalesce(p_status, case p_outcome
    when 'interested'         then 'interested'::public.lead_status
    when 'not_interested'     then 'not_interested'::public.lead_status
    when 'callback_requested' then 'callback'::public.lead_status
    when 'do_not_call'        then 'dnc'::public.lead_status
    when 'connected'          then 'contacted'::public.lead_status
    when 'wrong_number'       then 'unreachable'::public.lead_status
    when 'invalid_number'     then 'unreachable'::public.lead_status
    else null
  end);

  if p_outcome = 'not_interested' and coalesce(p_status, 'not_interested') <> 'dnc' then
    select (value #>> '{}')::integer into v_cool
      from public.app_settings where key = 'cooling_off_days';
    v_snooze := now() + make_interval(days => coalesce(v_cool, 45));
  end if;

  update public.leads
     set last_outcome   = p_outcome,
         status         = coalesce(v_status, status),
         next_action_at = coalesce(p_next_action_at, next_action_at),
         next_action    = coalesce(p_next_action, next_action),
         last_touch_at  = now(),
         do_not_call    = do_not_call or (p_outcome = 'do_not_call'),
         snoozed_until  = coalesce(v_snooze, snoozed_until),
         snooze_reason  = case when v_snooze is not null
                               then coalesce(p_notes, 'Said not interested on a call')
                               else snooze_reason end,
         notes          = case
                            when p_notes is null or p_notes = '' then notes
                            else trim(both e'\n' from
                                 coalesce(notes || e'\n', '') ||
                                 to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') ||
                                 ' — ' || p_notes)
                          end
   where business_id = v_biz;

  get diagnostics v_rows = row_count;

  -- A removal request is honoured here and now, keyed on the phone number so a
  -- duplicate listing of the same shop is covered too. No delay, no confirmation
  -- step: this is the promise printed on every report that has been sent.
  if p_outcome = 'do_not_call' then
    select phone, name into v_phone, v_name from public.businesses where id = v_biz;
    if v_phone is not null then
      insert into public.do_not_call (phone, business_id, business_name, reason, added_by)
      values (v_phone, v_biz, v_name,
              coalesce(p_notes, 'Asked to be removed on call'), v_agent)
      on conflict (phone) do nothing;
    end if;
  end if;

  insert into public.activities (business_id, kind, channel, direction, outcome, body, meta, actor)
  values (v_biz, 'call', 'call', 'out', p_outcome, p_notes,
          jsonb_build_object('call_id', p_call_id, 'snoozed_until', v_snooze), v_agent);

  if p_next_action_at is not null then
    insert into public.tasks (business_id, title, due_at, assigned_to)
    values (v_biz, coalesce(p_next_action, 'Follow up'), p_next_action_at, v_agent);
  end if;

  return jsonb_build_object(
    'ok', v_rows > 0,
    'business_id', v_biz,
    'status', v_status,
    'snoozed_until', v_snooze,
    'lead_updated', v_rows);
end;
$$;

grant execute on function
  public.set_call_outcome(bigint, public.call_outcome, text, public.lead_status, timestamptz, text)
  to authenticated;
