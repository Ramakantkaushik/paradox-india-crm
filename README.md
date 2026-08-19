# Paradox — India Outreach CRM

Live: **https://paradox-india-crm-one.vercel.app** (hnd1, beside the database)

A phone-first outreach CRM over the India dataset: 230,033 businesses, 7,449
generated website reviews, and click-to-call through Twilio.

India only. Foreign outreach lives in a separate stack and none of its tables,
enums or country columns are reproduced here. There is deliberately no
`country_code` column — every row is India, so the column would be 230,033
copies of the same value and a standing invitation to mix the two datasets.

## Why phone-first

Coverage across the 7,449 businesses that have a report:

| Channel   | Coverage | Notes |
| --------- | -------- | ----- |
| Phone     | 99.3%    | the only channel that reaches the whole set |
| Website   | 100%     | by definition, a report needs a site to review |
| Email     | 73.8%    | was 12%, lifted by mining the crawl (below) |
| Instagram | 7.9%     | |
| WhatsApp  | 4.8%     | |
| LinkedIn  | 3.5%     | |

An email-first build would reach 12% of the businesses we have reports for, and a
LinkedIn-first one 3.5%. So the pipeline, the schema, the queue and the guard
rails are all shaped around a phone call.

Two traps in the source data drove specific decisions:

- **`domain` is 18% filled while `website` is 100%.** Nothing joins on domain.
  Everything keys on `business_id`, and the domain is derived from `website` in
  the ETL. A domain join would silently drop most of India.
- **`notes` is empty in all 230,033 rows.** It is not carried over; the CRM has
  its own `activities` timeline instead.

## What the ETL found and fixed

- **Email coverage 12% → 73.8%.** The report index carries phone only, but 5,415
  of the 8,493 crawled sites expose a contact address. Those are merged into
  `businesses.email_all` during the load, and `email_source` records whether an
  address came from Maps, the crawl, or both.
- **4,277 phone numbers recovered.** The first parser rejected STD-code
  landlines: `01169271066` is Delhi 011-6927-1066, but stripping the trunk `0`
  leaves a leading `1`, which it refused. `11` (Delhi), `141` (Jaipur) and `161`
  (Ludhiana) are all real area codes. This alone was 290 of the 7,449 reportable
  businesses.
- **Audits collapsed 145,584 → 120,668.** The source has up to 77 audit rows for
  a single business. Left as-is, every list query would fan out and every count
  would be inflated.
- **All three source CSVs are UTF-8 BOM-prefixed,** so the first column reads
  back as `\ufeffbusiness_id`. The ETL reads them as `utf-8-sig`.
- **The 400-row dialling plan has no id column.** Rows resolve to a
  `business_id` through the `-<id>.html` suffix of the report filename — 400/400.

## Architecture

```
Postgres (Supabase)          Next.js 16 (Vercel)         Twilio
─────────────────────        ────────────────────        ──────────
imported read model          server components           agent_first / bridge
  businesses  230,033          /dashboard                 inline TwiML locally,
  audits      120,668          /queue                     webhooks in production
  reports       7,449          /leads  + filters
  call_sheet   16,471          /leads/[id]
  web_facts     8,493          /calls
  profiles      5,640          /reports
  outreach_seed 70,766         /settings
operational write model      route handlers
  leads, activities,           /api/call
  calls, deals, meetings,      /api/twilio/*
  tasks, do_not_call           /api/report/[file]
Storage: 7,449 report pages    /api/leads/export
```

The two halves are separate on purpose. `npm run db:load` replaces the imported
tables and never touches leads, calls, activities or deals, so a reload cannot
destroy call history.

### Notable decisions

- **`businesses.id` is the integer id from `paradox.db`, not a uuid.** It is
  already the join key across all three CSVs and is encoded in the filename of
  every one of the 7,449 reports. A uuid would mean maintaining a lookup table
  forever to gain nothing.
- **`leads` is sparse.** Seeding 230,033 rows to say `new` would be 230,033 rows
  of no information. A business with no lead row reads as `new` through `v_lead`,
  and a row is created on first touch.
- **Report HTML lives in Storage, not Postgres.** 7,449 files is 101 MB, which
  would take most of a 500 MB free-tier database.
- **`activities` is append-only.** No update or delete policy exists, so the
  record of what was said to a business survives any later status correction.
- **The daily call cap is enforced in the database,** inside `dial_precheck()`,
  not in the UI. It holds regardless of which screen or script places the call.

## Working a lead

The lead page is built to be used with the phone already ringing:

- **The review is embedded on the page**, open by default, in a sandboxed iframe
  pointed at the same route the business's own copy is served from — so what you
  read and what they are looking at cannot drift apart. Scroll it, or make it
  taller, without leaving the call.
- **Opener and three talking points** sit above it, taken from the call sheet.
  These are the words the report itself uses.
- **Dial** rings your phone first, then the business.
- **WhatsApp** opens with a personalised message already written.

### Sending the review on WhatsApp

Every lead row — in the list and in the queue — has a WhatsApp button. It opens
WhatsApp with the message pre-filled and **does not send**: you read it, edit it
if you want, and press send yourself. That was the requirement, and it is also
what keeps a business number from being banned for bulk messaging.

The message carries a **share link** (`/r/<token>`) rather than an attachment,
because the report lives behind login and a link to it would not open for the
recipient. Each send mints its own token, which:

- expires (14 days by default, `share_link_days`)
- can be revoked
- **records when the business opens it**

That last point is the useful one. "They read their review" is the warmest signal
in this dataset, so it surfaces on the dashboard, as a `read it` marker in the
lead list, as an `opened=yes` filter, and as a "Just read their review" sort. You
can still attach the page by hand as well.

Reach: **6,617 of the 7,449** reportable businesses (88.8%) can be messaged —
354 have a WhatsApp number on file, and the rest fall back to their phone *only
when it is a mobile*. Messaging a landline switchboard on WhatsApp goes nowhere,
so the button is disabled with a reason rather than failing silently.

Guard rails match the phone path: suppressed businesses are refused, there is a
separate and lower daily cap (`whatsapp_daily_cap`, 40), and the message copy
lives in `app_settings.whatsapp_template` so wording changes need no deploy.
Placeholders: `{name}` `{city}` `{domain}` `{top_gap}` `{score}` `{link}`
`{sender}`.

**Sending is blocked until `PUBLIC_BASE_URL` is a real https origin.** Without it
the link would resolve to `localhost`, and the failure mode is nasty: the business
gets a dead link while the CRM records a successful send, so nothing afterwards
reveals they never received anything. The endpoint returns 503 and mints no token
rather than logging a lie. Settings shows the state.

## Two kinds of "do not contact"

These are different things and the system keeps them apart, because collapsing
them either burns leads or breaks a promise.

| | `not_interested` | `dnc` |
| --- | --- | --- |
| What was said | "not right now" | "remove me" |
| Effect | cooling off, `cooling_off_days` (45) | permanent suppression |
| Calling | allowed, with a warning | blocked |
| WhatsApp | blocked until it lapses | blocked |
| Lists | hidden until it lapses | hidden always |
| Ends | by itself | never |

**A soft no parks the lead instead of losing it.** Say a shop owner is mid-lunch-
rush and says no. Previously that lead stayed in the working list and could be
called again next week, which wastes it. Now it sleeps for 45 days and comes back
once — a genuinely different conversation, after they have had time to look at the
review. The cooling-off period can be ended by hand from the lead page when
there's a reason, and the override is written to the timeline.

**A removal request is honoured immediately and without friction.** No
confirmation step, no delay, no cost to the recipient. It is keyed on the phone
number, so a duplicate listing of the same shop under a different id is covered
too. Three reasons this is not negotiable:

- Every one of the 7,449 reports already sent says *"Reply REMOVE and we will,
  and you will not hear from us again."* Making that harder breaks a promise
  already in writing.
- Ignoring opt-outs is the fastest way to get a WhatsApp business number banned,
  which ends the channel entirely.
- India's TCCCPR rules make honouring opt-outs an obligation, not a courtesy.

Names in this data carry marketing tails — *"Dr Vishal Rampuri | SIYASHA -
Centre for Advanced Cosmetic Surgery | Laser Skin Hair Clinic"*. The greeting
trims at `|` then ` - `, and anything still over 36 characters falls back to
"Hi there", because *"Hi Axiom India the Global Cell Phone Technology Apple"*
reads like a mail merge and truncating mid-name reads worse.

### The REMOVE promise

Every report footer says *"Prefer we delete your record? Reply REMOVE and we
will, and you will not hear from us again."* That is kept in three places:
`do_not_call` stores the number, `dial_precheck()` refuses to return it, and
`v_lead` hides suppressed businesses from every list unless explicitly asked for.
Suppression is by phone number, so a duplicate listing of the same shop under a
different id is also protected.

## Performance

Three measured problems, each fixed at the cause:

| Query | Before | After |
| ----- | ------ | ----- |
| Dashboard counts | 4,517 ms | 202 ms |
| Filter facets | 1,573 ms | 158 ms |
| Paged leads list (as an agent) | 5,303 ms | 529 ms |
| Exact count on a filter (as an agent) | 6,621 ms | 578 ms |

- **Precomputed aggregates.** The imported data is static between ETL runs, so
  counting 230,033 rows on every page load was waste. `refresh_stats()` fills
  `stats_snapshot` and `facet_cache` at the end of each load.
- **RLS helper hoisting.** Policies called `is_active_agent()` bare in `USING`,
  so Postgres re-evaluated it per row — 230,033 lookups to answer one question.
  Wrapping it as `(select public.is_active_agent())` makes it a single InitPlan.
  This was the 12x gap between `authenticated` and `service_role`.
- **`has_report` as an indexed column.** It is the most-used filter in the app
  and, as a view expression, could not be indexed. The ETL maintains it and
  `db:verify` asserts it agrees with the `reports` table.

Free tier note: the database sits at **377 MB of 500 MB**. Reloads no longer grow
it — the loader truncates rather than deletes, because `DELETE` leaves dead
tuples that plain `VACUUM` does not return to disk.

## Setup

Requires Node 20+, Python 3.10+, and the source data folders (`india/`,
`reports/`, `state/`) which are gitignored.

```bash
npm install
cp .env.example .env.local     # then fill it in

npm run db:migrate             # apply supabase/migrations in order
npm run db:load                # build the database from the local datasets
npm run db:reports             # upload the 7,449 report pages to Storage
npm run db:verify              # coverage and drift checks

npm run dev
```

Open the app and use **Create the first account**. The trigger on `auth.users`
makes the first account the admin; later sign-ups are agents.

### Tests

```bash
python etl/smoke_test.py       # database, RLS, suppression, cooling off  (44 checks)
python etl/page_test.py        # pages, report embed, WhatsApp, sharing   (37 checks)
python etl/page_test.py https://paradox-india-crm-one.vercel.app   # against prod
```

Both create a throwaway agent and delete it afterwards, so no test credentials
are left behind and the first real sign-up still becomes the admin.

## Calling

`agent_first` rings your phone, then dials the business, so a human is already on
the line when they answer. `bridge` dials the business first. Recording is off by
default and is a per-call choice — a recording of a business owner is personal
data.

Without `PUBLIC_BASE_URL`, outbound calls work but Twilio cannot send back status
or recordings, so outcomes are set by hand. On Vercel the deployment URL supplies
it and the webhooks work. Twilio trial accounts can only call verified numbers,
which is the most common reason a call fails.

Twilio's status is not a disposition: a call can be `completed` and still have
reached nobody useful. `calls.status` is Twilio's view, `calls.outcome` is the
agent's.

## Deploying to Vercel

Set these environment variables in the Vercel project:

| Variable | Notes |
| -------- | ----- |
| `NEXT_PUBLIC_SUPABASE_URL` | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | |
| `SUPABASE_SERVICE_ROLE_KEY` | server-only, bypasses all RLS |
| `TWILIO_ACCOUNT_SID` | |
| `TWILIO_AUTH_TOKEN` | |
| `TWILIO_PHONE_NUMBER` | |
| `MY_PHONE_NUMBER` | the handset Twilio rings first |
| `PUBLIC_BASE_URL` | the deployment URL, for TwiML and callbacks |
| `TWILIO_WEBHOOK_SECRET` | any long random string |

`SUPABASE_DB_URL` is **not** needed in Vercel. It is used only by the ETL, which
runs locally against the source data.

### Why `vercel.json` pins the region to `hnd1`

The Supabase project is in `ap-northeast-1` (Tokyo). Vercel defaults new projects
to `iad1` (US East), which would put every database query on a round trip across
the Pacific — roughly 150–200 ms each way, and the leads page makes three. `hnd1`
is Vercel's Tokyo region, so the functions sit beside the database. The operator's
own latency to the edge is much the same either way; the hop that matters is
app-to-database.

If you later move the Supabase project to a different region, change this to
match it.

### Setting them

Nine values across three environments is 27 chances to paste the service-role key
into the wrong box, so there is a script:

```bash
set VERCEL_TOKEN=...                              # vercel.com/account/tokens
python etl/vercel_env.py --project prj_xxx --dry-run
python etl/vercel_env.py --project prj_xxx
```

It reads `.env.local`, resolves the production URL for `PUBLIC_BASE_URL` from the
project itself, and upserts across production, preview and development. It
deliberately refuses to upload `SUPABASE_DB_URL`: that is a direct superuser
connection string used only by the ETL, and the deployed app has no reason to
hold it.

Environment variables are applied at build time, so **redeploy after setting
them**.

### Checking a deployment

`/api/health` needs no session — if the app is misconfigured then signing in is
precisely what does not work. It reports whether each variable is present, never
its value, plus whether Postgres is reachable and whether calling and sharing are
ready.

A missing required variable now renders a page naming it, instead of a bare
`Internal Server Error`. That was a real failure on the first deploy: the Supabase
client is constructed in `proxy.ts`, which runs on every request, so one unset
variable took out the whole site including the login page — leaving nothing to
read and nothing to fix from.

### If a deployment is "Blocked"

> The Deployment was blocked because the commit author does not have contributing
> access to the project on Vercel. Hobby teams do not support collaboration.

This is not a push failure and no access token will fix it. Vercel matches the
**commit author's email** against the Vercel account; the token only proves who
*pushed*. If `git config user.email` is an address that is not on the Vercel
account, every git-triggered build is refused while the push itself succeeds —
which is why the commits appear in the dashboard at all.

Check what the commits actually say, and what the account actually has:

```bash
git log -1 --pretty="%an <%ae>"
gh api user/emails            # or GitHub → Settings → Emails
```

Set the repo-local author to the address on the Vercel account and commit again.
Repo-local, so a machine-wide identity used for other work is left alone:

```bash
git config --local user.email you@example.com
```

Older commits stay blocked; only the newest one needs a valid author. Rewriting
history to fix them would mean a force push, which is not worth it.

The alternative, which sidesteps Git entirely, is a CLI deploy —
`python etl/vercel_setup.py --deploy`. It uploads the directory directly, so
neither the repo owner nor the commit author is consulted.

### First sign-in

This project has email confirmation enabled, so the sign-up button sends a
confirmation mail rather than logging you straight in, and Supabase's built-in
SMTP is rate limited to a couple of messages an hour. Create accounts directly
instead:

```bash
python etl/create_admin.py you@example.com --password 'something long'
```

The first account created becomes the admin. To allow ordinary self-service
sign-up later, turn on "Confirm email" → off in Supabase → Authentication →
Providers → Email.
