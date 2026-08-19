-- Paradox India CRM — extensions and enumerated types.
--
-- This system is India-only. Foreign outreach lives in a separate stack and
-- none of its tables, enums, or country columns are reproduced here. There is
-- deliberately no country_code column: every row is India, so a country column
-- would be 230,033 copies of the same value and an invitation to mix the two
-- datasets back together.

create extension if not exists pg_trgm;      -- fuzzy business-name search
create extension if not exists btree_gin;    -- composite gin indexes on filters

-- ---------------------------------------------------------------------------
-- Pipeline state
-- ---------------------------------------------------------------------------
do $$ begin
  create type lead_status as enum (
    'new',              -- never touched
    'queued',           -- placed on a dialling day
    'attempted',        -- dialled, never reached a human
    'contacted',        -- spoke to someone
    'callback',         -- asked us to call back
    'interested',
    'not_interested',
    'meeting_booked',
    'proposal_sent',
    'won',
    'lost',
    'unreachable',      -- exhausted attempts
    'dnc'               -- asked to be removed
  );
exception when duplicate_object then null; end $$;

-- Outcomes are phone-shaped on purpose. Phone is the only channel that reaches
-- the whole reportable set: email covers 12% of it and LinkedIn 4%, so an
-- email-first or LinkedIn-first funnel would be unable to describe most calls.
do $$ begin
  create type call_outcome as enum (
    'connected',
    'no_answer',
    'busy',
    'voicemail',
    'gatekeeper',        -- reached staff, not the decision maker
    'wrong_number',
    'invalid_number',
    'language_barrier',
    'callback_requested',
    'interested',
    'not_interested',
    'do_not_call',
    'failed'             -- carrier/Twilio failure, not a human outcome
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type activity_kind as enum (
    'call', 'note', 'status_change', 'whatsapp', 'email',
    'report_sent', 'meeting', 'task', 'import'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type outreach_channel as enum (
    'call', 'whatsapp', 'email', 'instagram', 'linkedin', 'facebook', 'other'
  );
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Data-shape enums, taken from the actual distinct values in the source
-- ---------------------------------------------------------------------------

-- call_sheet.site_verdict has exactly three values across all 16,471 rows.
-- CHAIN/PLATFORM matter commercially: a Bata outlet cannot buy a website,
-- because stores.bata.com is shared by 213 differently-named businesses.
do $$ begin
  create type site_verdict as enum ('OWN', 'CHAIN', 'PLATFORM');
exception when duplicate_object then null; end $$;

do $$ begin
  create type capability_band as enum ('critical', 'weak', 'average', 'strong', 'unknown');
exception when duplicate_object then null; end $$;

do $$ begin
  create type phone_kind as enum ('mobile', 'landline', 'none');
exception when duplicate_object then null; end $$;

do $$ begin
  create type deal_stage as enum ('open', 'proposal', 'negotiation', 'won', 'lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type meeting_status as enum (
    'proposed', 'confirmed', 'completed', 'no_show', 'cancelled'
  );
exception when duplicate_object then null; end $$;
