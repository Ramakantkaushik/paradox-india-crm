-- Imported read model: the scraped/audited universe.
-- These tables are rebuilt by the ETL and are never edited by the app.

-- ---------------------------------------------------------------------------
-- agents (an app-level mirror of auth.users)
-- ---------------------------------------------------------------------------
create table if not exists agents (
  id                uuid primary key references auth.users(id) on delete cascade,
  email             text not null unique,
  full_name         text not null,
  avatar_url        text,
  role              text not null default 'agent' check (role in ('admin', 'agent')),
  daily_call_target integer not null default 40,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table agents is
  'Callers. Mirrors auth.users so the CRM can join on a real FK and enforce RLS.';

-- ---------------------------------------------------------------------------
-- businesses
-- ---------------------------------------------------------------------------
-- The primary key is the integer id carried over from paradox.db rather than a
-- fresh uuid. That id is already the join key across all three CSVs and is
-- encoded in the filename of every one of the 7,449 generated reports
-- (`ncollections-shoes-66667.html`). Swapping in a uuid would mean maintaining
-- a lookup table forever to gain nothing.
create table if not exists businesses (
  id              bigint primary key,
  dedup_key       text not null unique,
  name            text,
  name_norm       text,                       -- lowercased/depunctuated, for search
  category        text,                       -- raw Maps category
  family          text,                       -- demo family: dental/food/beauty/...

  -- 'MG Road, Bengaluru' splits into city=Bengaluru, locality=MG Road,
  -- state=Karnataka; 'Bhopal, Madhya Pradesh' into city=Bhopal,
  -- state=Madhya Pradesh. The raw value is kept so nothing is lost.
  city_raw        text,
  city            text,
  locality        text,
  state           text,

  -- Phone is the primary channel, so it is parsed rather than stored as found.
  -- Source values include multiple numbers separated by '|', bare 10-digit
  -- mobiles, STD-prefixed landlines, and a handful of rows with ISO dates
  -- concatenated into the field.
  phone_raw       text,
  phone           text,                       -- E.164, mobile preferred
  phone_all       text[] not null default '{}',
  phone_kind      phone_kind not null default 'none',

  whatsapp_url    text,                        -- stored as a full wa link
  whatsapp        text,                        -- E.164 extracted from that link
  email           text,
  email_all       text[] not null default '{}',
  email_source    text,                        -- maps / web / both

  website         text,
  -- Derived from `website` in the ETL, never copied from the source `domain`
  -- column: that column is 18% filled for reportable rows while website is
  -- 100%, so any join keyed on it drops most of India.
  domain          text,
  is_builder_site boolean not null default false,   -- netlify/grexa/site123/...
  chain_size      integer not null default 1,       -- businesses sharing this domain

  instagram       text,
  linkedin        text,
  facebook        text,
  twitter         text,

  address         text,
  rating          numeric(2,1),
  reviews         integer,
  maps_url        text,

  has_website     boolean not null default false,
  source          text,                        -- discovery / webextract / audit

  -- Bitmask of reachable channels, so "has phone AND instagram" is one
  -- indexed integer test instead of six IS NOT NULL predicates.
  -- 1 phone, 2 whatsapp, 4 email, 8 instagram, 16 facebook,
  -- 32 linkedin, 64 twitter, 128 maps, 256 website
  channel_mask    integer not null default 0,
  channel_count   integer not null default 0,

  created_at      timestamptz,
  updated_at      timestamptz
);

comment on column businesses.chain_size is
  'How many businesses share this domain. 394 rows point at oyorooms.com; they '
  'are franchise listings, not prospects who can commission a website.';

-- ---------------------------------------------------------------------------
-- audits (collapsed to one row per business)
-- ---------------------------------------------------------------------------
-- The source has 145,584 audit rows over 120,668 businesses, with up to 77 rows
-- for a single business. The ETL keeps one: status='ok' preferred, then the most
-- recent. Left uncollapsed, every list query would fan out and row counts would
-- silently inflate.
create table if not exists audits (
  business_id              bigint primary key references businesses(id) on delete cascade,
  domain                   text,
  final_url                text,
  status                   text,          -- ok / error / timeout / skipped
  error                    text,
  score                    integer,
  criticality              text,
  critical                 integer,
  high                     integer,
  medium                   integer,
  low                      integer,
  issue_count              integer,
  https                    boolean,
  no_viewport              boolean,
  missing_title            boolean,
  missing_meta             boolean,
  no_h1                    boolean,
  no_schema                boolean,
  missing_security_headers integer,
  pages_crawled            integer,
  total_html_bytes         bigint,
  css_files                integer,
  js_files                 integer,
  images                   integer,
  tech                     text,
  cms_version              text,
  top_issues               text,
  audits_seen              integer not null default 1,  -- raw rows collapsed into this
  audited_at               timestamptz
);

-- ---------------------------------------------------------------------------
-- reports — the 7,449 businesses that have a rendered HTML review
-- ---------------------------------------------------------------------------
-- The HTML itself is not stored here. 7,450 files come to 107 MB, which would
-- consume most of a Supabase free-tier database; it goes to Storage and this
-- table keeps the path.
create table if not exists reports (
  business_id      bigint primary key references businesses(id) on delete cascade,
  report_file      text not null unique,
  storage_path     text,

  -- from state/india_report_index.csv
  capability_score integer,
  band             capability_band not null default 'unknown',
  measured         integer,
  unmeasurable     integer,
  pages_read       integer,
  critical_gaps    integer,
  total_gaps       integer,
  present          integer,
  top_gap          text,

  -- from india/call_sheet.csv: the pitch copy actually spoken on the call
  audit_score      integer,
  issues           integer,
  critical         integer,
  reviews          integer,
  opener           text,
  point_1          text,
  point_2          text,
  point_3          text,
  total_findings   integer,
  site_verdict     site_verdict,
  site_note        text,

  html_bytes       integer,
  created_at       timestamptz not null default now()
);

comment on table reports is
  'One row per generated report. capability_score comes from the report index; '
  'opener/point_1..3 come from the call sheet and are the words used on the call.';

-- ---------------------------------------------------------------------------
-- call_sheet — the wider candidate universe (16,471), report or not
-- ---------------------------------------------------------------------------
create table if not exists call_sheet (
  business_id    bigint primary key references businesses(id) on delete cascade,
  score          integer,
  issues         integer,
  critical       integer,
  reviews        integer,
  opener         text,
  point_1        text,
  point_2        text,
  point_3        text,
  total_findings integer,
  site_verdict   site_verdict,
  site_note      text,
  report_file    text,
  has_report     boolean not null default false
);

comment on table call_sheet is
  'Candidate universe. 7,449 of these 16,471 rows have a report; the largest '
  'opener group (7,224) is "You do not have a website of your own", which is a '
  'different conversation from fixing an existing site.';

-- ---------------------------------------------------------------------------
-- web_facts — mined from india/rendered/*.json
-- ---------------------------------------------------------------------------
-- Keyed on domain, not business_id, because a domain legitimately maps to many
-- businesses (chains). Contact details found here are merged into
-- businesses.email_all during the ETL, so the app never has to join on domain
-- at runtime.
create table if not exists web_facts (
  domain          text primary key,
  business_id     bigint references businesses(id) on delete set null,
  matched_count   integer not null default 1,   -- businesses sharing this domain
  final_url       text,
  status          text,
  http_status     integer,
  rendered        boolean,
  crawled_at      timestamptz,
  title           text,
  description     text,
  pages           integer,
  words           integer,
  has_viewport    boolean,
  forms           integer,
  real_inputs     integer,
  ctas            integer,
  images          integer,
  nav_items       integer,
  emails          text[] not null default '{}',
  phones          text[] not null default '{}',
  whatsapp        text,
  schema_types    text[] not null default '{}',
  has_schema      boolean,
  server          text,
  tech            text
);

comment on table web_facts is
  '8,493 crawled sites. 5,454 carry a contact email, against 910 emails on the '
  'whole reportable set, so this is the main source of email coverage.';

-- ---------------------------------------------------------------------------
-- profiles — LLM-extracted business profiles
-- ---------------------------------------------------------------------------
create table if not exists profiles (
  business_id   bigint primary key references businesses(id) on delete cascade,
  name          text,
  tagline       text,
  about         text,
  services      jsonb not null default '[]',
  hours         text,
  keywords      jsonb not null default '[]',
  phone         text,
  email         text,
  socials       jsonb not null default '{}',
  primary_color text,
  logo          text,
  source_url    text,
  via           text,          -- llm_pool / groq / heuristic
  built_at      timestamptz
);

-- ---------------------------------------------------------------------------
-- outreach_seed — the previous pipeline's scoring, kept as a signal
-- ---------------------------------------------------------------------------
-- Imported as advisory input only. Live pipeline state belongs to `leads`, so
-- the old status/contacted_at columns are deliberately not carried over.
create table if not exists outreach_seed (
  business_id       bigint primary key references businesses(id) on delete cascade,
  priority          integer,
  tier              text,
  score             integer,
  suggested_package text,
  pitch_hook        text,
  top_issues        text
);
