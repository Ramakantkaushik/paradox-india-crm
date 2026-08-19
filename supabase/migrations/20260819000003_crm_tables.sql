-- Operational write model: everything the CRM itself creates.
-- Rebuilding the imported tables must never destroy these, so they are kept
-- in separate migrations and the ETL only ever truncates the read model.

-- ---------------------------------------------------------------------------
-- leads — pipeline state, one row per business that has entered the funnel
-- ---------------------------------------------------------------------------
-- Sparse on purpose. Seeding 230,033 rows to say 'new' would be 230,033 rows of
-- no information; a business without a lead row reads as 'new' through v_lead,
-- and a row is created on first touch.
create table if not exists leads (
  business_id    bigint primary key references businesses(id) on delete cascade,
  status         lead_status not null default 'new',
  last_outcome   call_outcome,
  assigned_to    uuid references agents(id) on delete set null,
  priority       integer not null default 0,
  attempts       integer not null default 0,
  last_called_at timestamptz,
  last_touch_at  timestamptz,
  next_action_at timestamptz,
  next_action    text,
  tags           text[] not null default '{}',
  notes          text not null default '',

  -- Soft lock so two agents cannot dial the same business at once. Claimed on
  -- open, released on save, and treated as expired after 15 minutes.
  locked_by      uuid references agents(id) on delete set null,
  locked_at      timestamptz,

  do_not_call    boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- activities — append-only timeline
-- ---------------------------------------------------------------------------
create table if not exists activities (
  id          bigserial primary key,
  business_id bigint not null references businesses(id) on delete cascade,
  kind        activity_kind not null,
  channel     outreach_channel,
  direction   text not null default 'out' check (direction in ('out', 'in')),
  outcome     call_outcome,
  body        text,
  meta        jsonb not null default '{}',
  actor       uuid references agents(id) on delete set null,
  at          timestamptz not null default now()
);

comment on table activities is
  'Append-only. Never updated or deleted, so the history of what was said to a '
  'business survives any later status correction.';

-- ---------------------------------------------------------------------------
-- calls — one row per Twilio call
-- ---------------------------------------------------------------------------
create table if not exists calls (
  id               bigserial primary key,
  business_id      bigint references businesses(id) on delete set null,
  agent_id         uuid references agents(id) on delete set null,

  twilio_call_sid  text unique,
  to_number        text not null,
  from_number      text,
  agent_number     text,

  -- agent_first rings the agent, then dials the client, so the agent is already
  -- on the line when the business answers. bridge dials the client first.
  mode             text not null default 'agent_first'
                     check (mode in ('agent_first', 'bridge', 'message')),
  record           boolean not null default false,

  status           text not null default 'queued',  -- Twilio call status
  duration_seconds integer not null default 0,
  recording_url    text,
  recording_sid    text,
  price            numeric(10,4),
  price_unit       text,
  error_code       text,
  error_message    text,

  outcome          call_outcome,     -- our disposition, set by the agent
  notes            text,
  queue_day        integer,

  started_at       timestamptz not null default now(),
  answered_at      timestamptz,
  ended_at         timestamptz,
  updated_at       timestamptz not null default now()
);

comment on column calls.outcome is
  'Set by the agent, distinct from Twilio''s status: a call can be '
  'status=completed and outcome=gatekeeper.';

-- ---------------------------------------------------------------------------
-- call_queue — the dialling plan
-- ---------------------------------------------------------------------------
create table if not exists call_queue (
  id               bigserial primary key,
  day              integer not null,
  position         integer,
  business_id      bigint not null references businesses(id) on delete cascade,
  phone            text,
  talking_point    text,
  capability_score integer,
  critical_gaps    integer,
  assigned_to      uuid references agents(id) on delete set null,
  done             boolean not null default false,
  done_at          timestamptz,
  created_at       timestamptz not null default now(),
  unique (day, business_id)
);

comment on table call_queue is
  'Seeded with the 400-row plan from state/india_call_list.csv (10 days x 40). '
  'Rows resolve to a business_id through the -<id>.html suffix of the report '
  'filename, since that CSV has no id column of its own.';

-- ---------------------------------------------------------------------------
-- meetings
-- ---------------------------------------------------------------------------
create table if not exists meetings (
  id               bigserial primary key,
  business_id      bigint not null references businesses(id) on delete cascade,
  call_id          bigint references calls(id) on delete set null,
  booked_by        uuid references agents(id) on delete set null,
  scheduled_at     timestamptz not null,
  timezone         text not null default 'Asia/Kolkata',
  duration_minutes integer not null default 15,
  topic            text,
  meeting_link     text,
  status           meeting_status not null default 'proposed',
  reminder_sent_at timestamptz,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- deals
-- ---------------------------------------------------------------------------
create table if not exists deals (
  id             bigserial primary key,
  business_id    bigint not null references businesses(id) on delete cascade,
  stage          deal_stage not null default 'open',
  package        text,
  amount         numeric(12,2),
  currency       text not null default 'INR',
  owner          uuid references agents(id) on delete set null,
  expected_close date,
  won_at         timestamptz,
  lost_reason    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table if not exists tasks (
  id          bigserial primary key,
  business_id bigint references businesses(id) on delete cascade,
  title       text not null,
  due_at      timestamptz,
  assigned_to uuid references agents(id) on delete set null,
  done        boolean not null default false,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);

-- ---------------------------------------------------------------------------
-- do_not_call
-- ---------------------------------------------------------------------------
-- Every report footer says "Prefer we delete your record? Reply REMOVE and we
-- will, and you will not hear from us again." This table is how that promise is
-- kept, and dial_precheck() refuses to return a number that appears here.
create table if not exists do_not_call (
  id            bigserial primary key,
  phone         text unique,
  business_id   bigint references businesses(id) on delete set null,
  business_name text,
  reason        text,
  added_by      uuid references agents(id) on delete set null,
  added_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- saved_views — named filter sets
-- ---------------------------------------------------------------------------
create table if not exists saved_views (
  id         bigserial primary key,
  name       text not null,
  query      jsonb not null,
  owner      uuid references agents(id) on delete cascade,
  is_shared  boolean not null default false,
  created_at timestamptz not null default now(),
  unique (owner, name)
);

-- ---------------------------------------------------------------------------
-- app_settings — single-row-per-key config
-- ---------------------------------------------------------------------------
create table if not exists app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

insert into app_settings (key, value) values
  ('daily_call_cap',   '120'::jsonb),
  ('call_window',      '{"start":"10:00","end":"19:00","tz":"Asia/Kolkata"}'::jsonb),
  ('max_attempts',     '4'::jsonb),
  ('callback_gap_days','3'::jsonb)
on conflict (key) do nothing;
