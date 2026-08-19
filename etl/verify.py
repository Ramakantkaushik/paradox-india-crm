"""Post-load sanity checks. Compares the loaded data against the known fill
rates, so a silent ETL regression shows up as a number rather than a bad call."""
from __future__ import annotations

import os
import pathlib

import psycopg
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")

QUERIES = [
    # businesses.has_report duplicates what a join to reports would tell us. It
    # exists because the join could not be indexed and cost 2.3s per count. Both
    # sides are written by the same ETL run, and this is the assertion that they
    # did not drift. Anything other than 0 / 0 / 7449 is a bug in the loader.
    ("has_report agrees with the reports table (expect 0, 0, 7449)", """
        select
          (select count(*) from businesses b
            where b.has_report and not exists
              (select 1 from reports r where r.business_id = b.id))  as flagged_without_report,
          (select count(*) from reports r
             join businesses b on b.id = r.business_id
            where not b.has_report)                                 as report_without_flag,
          (select count(*) from businesses where has_report)         as flagged_total"""),

    ("stats cache freshness", """
        select refreshed_at,
               businesses_total, reports_total, with_phone, weak_sites,
               (select count(*) from businesses) = businesses_total as businesses_agree,
               (select count(*) from reports)    = reports_total    as reports_agree
          from stats_snapshot where id = 1"""),

    ("row counts", """
        select 'businesses' t, count(*) n from businesses
        union all select 'audits', count(*) from audits
        union all select 'reports', count(*) from reports
        union all select 'call_sheet', count(*) from call_sheet
        union all select 'web_facts', count(*) from web_facts
        union all select 'profiles', count(*) from profiles
        union all select 'outreach_seed', count(*) from outreach_seed
        union all select 'call_queue', count(*) from call_queue
        order by 1"""),

    ("channel coverage — reportable set (expect phone 100%)", """
        select count(*) reportable,
               round(100.0*count(phone)   /count(*),1) pct_phone,
               round(100.0*count(whatsapp)/count(*),1) pct_whatsapp,
               round(100.0*count(email)   /count(*),1) pct_email,
               round(100.0*count(instagram)/count(*),1) pct_instagram,
               round(100.0*count(linkedin)/count(*),1) pct_linkedin,
               round(100.0*count(website) /count(*),1) pct_website,
               round(100.0*count(domain)  /count(*),1) pct_domain
          from v_lead where has_report"""),

    ("email lift on the reportable set", """
        select email_source, count(*)
          from businesses b join reports r on r.business_id=b.id
         group by email_source order by 2 desc"""),

    ("phone parsing", """
        select phone_kind, count(*) from businesses group by phone_kind order by 2 desc"""),

    ("capability bands (reportable)", """
        select band, count(*), min(capability_score) lo, max(capability_score) hi
          from reports group by band order by 3"""),

    ("site verdict", """
        select site_verdict, count(*) from reports group by site_verdict order by 2 desc"""),

    ("chains that cannot buy a website", """
        select domain, chain_size, count(*) reportable
          from v_lead where has_report and chain_size > 20
         group by domain, chain_size order by chain_size desc limit 8"""),

    ("state coverage", """
        select coalesce(state,'(unparsed)') state, count(*)
          from businesses group by state order by 2 desc limit 12"""),

    ("unparsed places", """
        select count(*) filter (where city is null) no_city,
               count(*) filter (where state is null) no_state,
               count(*) total from businesses"""),

    ("dialling queue", """
        select day, count(*), count(phone) with_phone
          from call_queue group by day order by day"""),

    ("database size", """
        select pg_size_pretty(pg_database_size(current_database())) total,
               pg_size_pretty(pg_total_relation_size('businesses')) businesses,
               pg_size_pretty(pg_total_relation_size('audits')) audits,
               pg_size_pretty(pg_total_relation_size('outreach_seed')) outreach_seed"""),

    ("v_lead spot check", """
        select business_id, left(name,28) name, city, state, phone, phone_kind,
               capability_score, band, critical_gaps, left(top_gap,26) top_gap,
               site_verdict, status
          from v_lead where has_report and phone is not null
         order by capability_score asc nulls last limit 8"""),
]


def main() -> None:
    with psycopg.connect(os.environ["SUPABASE_DB_URL"], connect_timeout=30) as conn:
        for title, sql in QUERIES:
            print(f"\n=== {title}")
            cur = conn.execute(sql)
            names = [d.name for d in cur.description]
            rows = cur.fetchall()
            widths = [
                max(len(names[i]), *(len(str(r[i])) for r in rows)) if rows else len(names[i])
                for i in range(len(names))
            ]
            print("  " + "  ".join(nm.ljust(widths[i]) for i, nm in enumerate(names)))
            for r in rows:
                print("  " + "  ".join(str(v).ljust(widths[i]) for i, v in enumerate(r)))


if __name__ == "__main__":
    main()
