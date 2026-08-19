"""Build the Supabase database from the local India datasets.

Sources
    india/paradox.db            businesses / audits / profiles / outreach
    india/call_sheet.csv        16,471 candidates with pitch copy
    state/india_report_index.csv 7,449 generated reports
    state/india_call_list.csv   400-row dialling plan (10 days x 40)
    india/rendered/*.json       8,493 crawled sites

Method
    Everything is COPYed into UNLOGGED, all-TEXT staging tables and then moved
    across with explicit casts. Loading straight into the typed tables would mean
    negotiating enums and text[] through the COPY binary protocol; staging keeps
    every cast visible in SQL where it can be read and corrected.

    Only the imported read model is replaced. leads / activities / calls / deals
    are never touched, so a re-run cannot destroy call history.

    python etl/build_and_load.py
    python etl/build_and_load.py --only businesses,reports
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import pathlib
import sqlite3
import sys
import time
from collections import Counter, defaultdict

import psycopg
from dotenv import load_dotenv

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import normalize as nz  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
PARADOX = ROOT / "india" / "paradox.db"
CALL_SHEET = ROOT / "india" / "call_sheet.csv"
REPORT_INDEX = ROOT / "state" / "india_report_index.csv"
CALL_LIST = ROOT / "state" / "india_call_list.csv"
RENDERED = ROOT / "india" / "rendered"
REPORTS_DIR = ROOT / "reports"

# The source CSVs are written with a UTF-8 BOM, so the first column name comes
# back as '\ufeffbusiness_id' with plain utf-8 and every lookup on it misses.
CSV_ENCODING = "utf-8-sig"

ARR = "|"  # array delimiter; safe because E.164 numbers and emails cannot contain it


def log(msg: str) -> None:
    print(f"  {msg}", flush=True)


def pg_connect() -> psycopg.Connection:
    load_dotenv(ROOT / ".env.local")
    url = os.environ.get("SUPABASE_DB_URL", "").strip()
    if not url:
        sys.exit("SUPABASE_DB_URL missing from .env.local")
    return psycopg.connect(url, autocommit=False, connect_timeout=30)


def sqlite_connect() -> sqlite3.Connection:
    if not PARADOX.exists():
        sys.exit(f"not found: {PARADOX}")
    c = sqlite3.connect(f"file:{PARADOX}?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    return c


def arr(vals) -> str | None:
    vals = [v for v in (vals or []) if v]
    return ARR.join(str(v) for v in vals) if vals else None


# ===========================================================================
# staging
# ===========================================================================

STAGING = {
    "stg_businesses": """
        id text, dedup_key text, name text, name_norm text, category text,
        family text, city_raw text, city text, locality text, state text,
        phone_raw text, phone text, phone_all text, phone_kind text,
        whatsapp_url text, whatsapp text, email text, email_all text,
        email_source text, website text, domain text, is_builder_site text,
        chain_size text, instagram text, linkedin text, facebook text,
        twitter text, address text, rating text, reviews text, maps_url text,
        has_website text, source text, channel_mask text, channel_count text,
        created_at text, updated_at text, has_report text""",
    "stg_audits": """
        business_id text, domain text, final_url text, status text, error text,
        score text, criticality text, critical text, high text, medium text,
        low text, issue_count text, https text, no_viewport text,
        missing_title text, missing_meta text, no_h1 text, no_schema text,
        missing_security_headers text, pages_crawled text, total_html_bytes text,
        css_files text, js_files text, images text, tech text, cms_version text,
        top_issues text, audits_seen text, audited_at text""",
    "stg_reports": """
        business_id text, report_file text, storage_path text,
        capability_score text, band text, measured text, unmeasurable text,
        pages_read text, critical_gaps text, total_gaps text, present text,
        top_gap text, audit_score text, issues text, critical text, reviews text,
        opener text, point_1 text, point_2 text, point_3 text,
        total_findings text, site_verdict text, site_note text, html_bytes text""",
    "stg_call_sheet": """
        business_id text, score text, issues text, critical text, reviews text,
        opener text, point_1 text, point_2 text, point_3 text,
        total_findings text, site_verdict text, site_note text,
        report_file text, has_report text""",
    "stg_web_facts": """
        domain text, business_id text, matched_count text, final_url text,
        status text, http_status text, rendered text, crawled_at text,
        title text, description text, pages text, words text, has_viewport text,
        forms text, real_inputs text, ctas text, images text, nav_items text,
        emails text, phones text, whatsapp text, schema_types text,
        has_schema text, server text, tech text""",
    "stg_profiles": """
        business_id text, name text, tagline text, about text, services text,
        hours text, keywords text, phone text, email text, socials text,
        primary_color text, logo text, source_url text, via text, built_at text""",
    "stg_outreach_seed": """
        business_id text, priority text, tier text, score text,
        suggested_package text, pitch_hook text, top_issues text""",
    "stg_call_queue": """
        day text, position text, business_id text, phone text,
        talking_point text, capability_score text, critical_gaps text""",
}


def make_staging(conn: psycopg.Connection, names: list[str]) -> None:
    for n in names:
        conn.execute(f"drop table if exists {n}")
        conn.execute(f"create unlogged table {n} ({STAGING[n]})")
    conn.commit()


def copy_rows(conn: psycopg.Connection, table: str, cols: list[str], rows) -> int:
    n = 0
    collist = ", ".join(cols)
    with conn.cursor() as cur:
        with cur.copy(f"copy {table} ({collist}) from stdin") as cp:
            for r in rows:
                cp.write_row(r)
                n += 1
                if n % 25000 == 0:
                    log(f"    {table}: {n:,}")
    conn.commit()
    return n


# ===========================================================================
# pass 1 — derived facts needed before businesses can be written
# ===========================================================================

def scan_domains(sq: sqlite3.Connection) -> tuple[Counter, dict]:
    """Count how many businesses share each domain, and map domain -> first id.

    chain_size is what separates a prospect from a franchise listing:
    stores.bata.com is named by 213 differently-named businesses, none of which
    can commission a website.
    """
    counts: Counter = Counter()
    first: dict[str, int] = {}
    for r in sq.execute("select id, website, domain from businesses"):
        d = nz.domain_from_website(r["website"], nz.clean(r["domain"]))
        if not d:
            continue
        counts[d] += 1
        first.setdefault(d, r["id"])
    return counts, first


def load_rendered() -> tuple[list[dict], dict[str, list[str]]]:
    """Parse the crawled site JSON. Returns rows plus domain -> emails.

    5,454 of the 8,493 crawled sites expose a contact email, against 910 emails
    across the whole reportable set, so this is the main source of email reach.
    """
    rows: list[dict] = []
    emails_by_domain: dict[str, list[str]] = {}
    if not RENDERED.is_dir():
        log("rendered/ not present, skipping web_facts")
        return rows, emails_by_domain

    files = sorted(RENDERED.iterdir())
    for i, fp in enumerate(files, 1):
        if fp.suffix != ".json":
            continue
        domain = fp.name[:-5].lower()
        try:
            j = json.loads(fp.read_text(encoding="utf-8", errors="replace"))
        except (json.JSONDecodeError, OSError):
            continue

        pages = j.get("pages") or []
        contact = j.get("contact") or {}
        meta = j.get("meta") or {}
        sd = j.get("structured_data") or []

        words = sum(nz.as_int(p.get("word_count"), 0) or 0 for p in pages)
        forms = sum(len(p.get("forms") or []) for p in pages)
        real_inputs = sum(nz.as_int(p.get("real_inputs"), 0) or 0 for p in pages)
        ctas = sum(len(p.get("ctas") or []) for p in pages)
        images = sum(len(p.get("images") or []) for p in pages)
        has_viewport = 1 if any(p.get("has_viewport") for p in pages) else 0

        schema_types: list[str] = []
        for block in sd:
            if isinstance(block, dict):
                t = block.get("@type")
                if isinstance(t, list):
                    schema_types.extend(str(x) for x in t)
                elif t:
                    schema_types.append(str(t))
        schema_types = sorted(set(schema_types))

        _, mails = nz.parse_emails(" ".join(contact.get("emails") or []))
        if mails:
            emails_by_domain[domain] = mails

        phones: list[str] = []
        for p in contact.get("phones") or []:
            primary, allp, _ = nz.parse_phones(str(p))
            for x in allp:
                if x not in phones:
                    phones.append(x)

        headers = j.get("server_headers") or {}
        tech = j.get("tech") or {}

        rows.append({
            "domain": domain,
            "final_url": nz.clean(j.get("final_url")),
            "status": nz.clean(j.get("status")),
            "http_status": nz.as_int(j.get("http_status")),
            "rendered": 1 if j.get("rendered") else 0,
            "crawled_at": nz.clean(j.get("crawled_at")),
            "title": (nz.clean(meta.get("title")) or "")[:500] or None,
            "description": (nz.clean(meta.get("description")) or "")[:1000] or None,
            "pages": len(pages),
            "words": words,
            "has_viewport": has_viewport,
            "forms": forms,
            "real_inputs": real_inputs,
            "ctas": ctas,
            "images": images,
            "nav_items": len(j.get("navigation") or []),
            "emails": arr(mails),
            "phones": arr(phones),
            "whatsapp": nz.parse_whatsapp(contact.get("whatsapp")),
            "schema_types": arr(schema_types),
            "has_schema": 1 if schema_types else 0,
            "server": nz.clean(headers.get("server")),
            "tech": nz.clean(json.dumps(tech, ensure_ascii=False)) if tech else None,
        })
        if i % 2000 == 0:
            log(f"    rendered: {i:,}/{len(files):,}")
    return rows, emails_by_domain


# ===========================================================================
# builders
# ===========================================================================

BIZ_COLS = [c.split()[0] for c in STAGING["stg_businesses"].replace("\n", " ").split(",")]


def reportable_ids() -> set[int]:
    """business_ids that have a generated report.

    Read before businesses are written so has_report can be set inline, rather
    than by a follow-up UPDATE over 230,033 rows that would bloat the table.
    """
    ids: set[int] = set()
    for row in read_csv(REPORT_INDEX):
        bid = nz.as_int(row.get("business_id"))
        rf = (nz.clean(row.get("report")) or "").replace("\\", "/").split("/")[-1]
        if bid is not None and rf:
            ids.add(bid)
    return ids


def build_businesses(sq, counts, emails_by_domain, with_report):
    """Normalize every business row. All 230,033 are region='in'."""
    stats = Counter()
    q = """select id, dedup_key, name, category, family, city, region, phone,
                  whatsapp, email, website, domain, instagram, linkedin,
                  facebook, twitter, address, rating, reviews, maps_url,
                  has_website, source, created_at, updated_at
             from businesses"""
    for r in sq.execute(q):
        if nz.clean(r["region"]) not in (None, "in"):
            stats["dropped_non_india"] += 1
            continue

        name = nz.clean(r["name"])
        city, locality, state = nz.split_place(nz.clean(r["city"]))
        phone, phone_all, phone_kind = nz.parse_phones(nz.clean(r["phone"]))
        wa_url = nz.clean(r["whatsapp"])
        whatsapp = nz.parse_whatsapp(wa_url)
        email, email_all = nz.parse_emails(nz.clean(r["email"]))
        website = nz.clean(r["website"])
        domain = nz.domain_from_website(website, nz.clean(r["domain"]))

        # Fill the email gap from the crawl when Maps had nothing.
        email_source = "maps" if email else None
        web_mails = emails_by_domain.get(domain or "", [])
        if web_mails:
            merged = list(email_all)
            for m in web_mails:
                if m not in merged:
                    merged.append(m)
            email_all = merged
            if not email:
                email = web_mails[0]
                email_source = "web"
                stats["email_from_web"] += 1
            else:
                email_source = "both"
        if email:
            stats["with_email"] += 1

        instagram = nz.clean(r["instagram"])
        linkedin = nz.clean(r["linkedin"])
        facebook = nz.clean(r["facebook"])
        twitter = nz.clean(r["twitter"])
        maps_url = nz.clean(r["maps_url"])

        mask = 0
        if phone:
            mask |= nz.CH_PHONE
            stats["with_phone"] += 1
        if whatsapp:
            mask |= nz.CH_WHATSAPP
        if email:
            mask |= nz.CH_EMAIL
        if instagram:
            mask |= nz.CH_INSTAGRAM
        if facebook:
            mask |= nz.CH_FACEBOOK
        if linkedin:
            mask |= nz.CH_LINKEDIN
        if twitter:
            mask |= nz.CH_TWITTER
        if maps_url:
            mask |= nz.CH_MAPS
        if website:
            mask |= nz.CH_WEBSITE
        channel_count = bin(mask).count("1")

        stats["total"] += 1
        yield (
            str(r["id"]), r["dedup_key"], name, nz.slug_norm(name),
            nz.clean(r["category"]), nz.clean(r["family"]), nz.clean(r["city"]),
            city, locality, state,
            nz.clean(r["phone"]), phone, arr(phone_all), phone_kind,
            wa_url, whatsapp, email, arr(email_all), email_source,
            website, domain, "1" if nz.is_builder_domain(domain) else "0",
            str(counts.get(domain or "", 1) or 1),
            instagram, linkedin, facebook, twitter,
            nz.clean(r["address"]),
            None if nz.as_float(r["rating"]) is None else str(nz.as_float(r["rating"])),
            None if nz.as_int(r["reviews"]) is None else str(nz.as_int(r["reviews"])),
            maps_url,
            str(nz.as_bool(r["has_website"])), nz.clean(r["source"]),
            str(mask), str(channel_count),
            nz.clean(r["created_at"]), nz.clean(r["updated_at"]),
            "1" if r["id"] in with_report else "0",
        )
    build_businesses.stats = stats


def build_audits(sq):
    """Collapse 145,584 audit rows over 120,668 businesses down to one each."""
    q = """
        select * from (
            select *,
                   row_number() over (
                     partition by business_id
                     order by (status='ok') desc, audited_at desc, id desc) rn,
                   count(*) over (partition by business_id) seen
              from audits
             where business_id is not null
        ) where rn = 1"""
    for r in sq.execute(q):
        yield (
            str(r["business_id"]), nz.clean(r["domain"]), nz.clean(r["final_url"]),
            nz.clean(r["status"]), nz.clean(r["error"]),
            nz.clean(r["score"]), nz.clean(r["criticality"]),
            nz.clean(r["critical"]), nz.clean(r["high"]), nz.clean(r["medium"]),
            nz.clean(r["low"]), nz.clean(r["issue_count"]),
            str(nz.as_bool(r["https"], None)) if nz.clean(r["https"]) else None,
            str(nz.as_bool(r["no_viewport"], None)) if nz.clean(r["no_viewport"]) else None,
            str(nz.as_bool(r["missing_title"], None)) if nz.clean(r["missing_title"]) else None,
            str(nz.as_bool(r["missing_meta"], None)) if nz.clean(r["missing_meta"]) else None,
            str(nz.as_bool(r["no_h1"], None)) if nz.clean(r["no_h1"]) else None,
            str(nz.as_bool(r["no_schema"], None)) if nz.clean(r["no_schema"]) else None,
            nz.clean(r["missing_security_headers"]),
            nz.clean(r["pages_crawled"]), nz.clean(r["total_html_bytes"]),
            nz.clean(r["css_files"]), nz.clean(r["js_files"]), nz.clean(r["images"]),
            nz.clean(r["tech"]), nz.clean(r["cms_version"]),
            nz.clean(r["top_issues"]), str(r["seen"]), nz.clean(r["audited_at"]),
        )


def read_csv(path: pathlib.Path) -> list[dict]:
    if not path.exists():
        log(f"missing {path.name}, skipping")
        return []
    with path.open(encoding=CSV_ENCODING, errors="replace", newline="") as f:
        return list(csv.DictReader(f))


def verdict(v):
    v = (nz.clean(v) or "").upper()
    return v if v in ("OWN", "CHAIN", "PLATFORM") else None


def build_reports(valid_ids):
    """Merge the report index with the call sheet's pitch copy."""
    sheet = {}
    for row in read_csv(CALL_SHEET):
        bid = nz.as_int(row.get("business_id"))
        if bid is not None:
            sheet[bid] = row

    seen = set()
    for row in read_csv(REPORT_INDEX):
        bid = nz.as_int(row.get("business_id"))
        if bid is None or bid not in valid_ids or bid in seen:
            continue
        seen.add(bid)
        rf = (nz.clean(row.get("report")) or "").replace("\\", "/").split("/")[-1]
        if not rf:
            continue
        cs = sheet.get(bid, {})
        html_bytes = None
        fp = REPORTS_DIR / rf
        if fp.exists():
            html_bytes = str(fp.stat().st_size)
        cap = nz.as_int(row.get("capability_score"))

        yield (
            str(bid), rf, rf,
            None if cap is None else str(cap), nz.capability_band(cap),
            nz.clean(row.get("measured")), nz.clean(row.get("unmeasurable")),
            nz.clean(row.get("pages_read")), nz.clean(row.get("critical_gaps")),
            nz.clean(row.get("total_gaps")), nz.clean(row.get("present")),
            nz.clean(row.get("top_gap")),
            nz.clean(cs.get("score")), nz.clean(cs.get("issues")),
            nz.clean(cs.get("critical")), nz.clean(cs.get("reviews")),
            nz.clean(cs.get("opener")), nz.clean(cs.get("point_1")),
            nz.clean(cs.get("point_2")), nz.clean(cs.get("point_3")),
            nz.clean(cs.get("total_findings")),
            verdict(cs.get("site_verdict")), nz.clean(cs.get("site_note")),
            html_bytes,
        )


def build_call_sheet(valid_ids):
    seen = set()
    for row in read_csv(CALL_SHEET):
        bid = nz.as_int(row.get("business_id"))
        if bid is None or bid not in valid_ids or bid in seen:
            continue
        seen.add(bid)
        rf = (nz.clean(row.get("report")) or "").replace("\\", "/").split("/")[-1] or None
        has = "1" if (rf and (REPORTS_DIR / rf).exists()) else "0"
        yield (
            str(bid), nz.clean(row.get("score")), nz.clean(row.get("issues")),
            nz.clean(row.get("critical")), nz.clean(row.get("reviews")),
            nz.clean(row.get("opener")), nz.clean(row.get("point_1")),
            nz.clean(row.get("point_2")), nz.clean(row.get("point_3")),
            nz.clean(row.get("total_findings")),
            verdict(row.get("site_verdict")), nz.clean(row.get("site_note")),
            rf, has,
        )


def build_call_queue(valid_ids):
    """india_call_list.csv has no id column; the report filename supplies it."""
    per_day: Counter = Counter()
    seen = set()
    unresolved = 0
    for row in read_csv(CALL_LIST):
        bid = nz.business_id_from_report(row.get("report"))
        day = nz.as_int(row.get("day"))
        if bid is None or bid not in valid_ids or day is None:
            unresolved += 1
            continue
        if bid in seen:
            continue
        seen.add(bid)
        per_day[day] += 1
        primary, _, _ = nz.parse_phones(nz.clean(row.get("phone")))
        yield (
            str(day), str(per_day[day]), str(bid), primary,
            nz.clean(row.get("talking_point")),
            nz.clean(row.get("capability_score")),
            nz.clean(row.get("critical_gaps")),
        )
    build_call_queue.unresolved = unresolved


def build_web_facts(rows, first_by_domain, counts):
    for r in rows:
        d = r["domain"]
        yield (
            d,
            str(first_by_domain[d]) if d in first_by_domain else None,
            str(counts.get(d, 1) or 1),
            r["final_url"], r["status"],
            None if r["http_status"] is None else str(r["http_status"]),
            str(r["rendered"]), r["crawled_at"], r["title"], r["description"],
            str(r["pages"]), str(r["words"]), str(r["has_viewport"]),
            str(r["forms"]), str(r["real_inputs"]), str(r["ctas"]),
            str(r["images"]), str(r["nav_items"]),
            r["emails"], r["phones"], r["whatsapp"], r["schema_types"],
            str(r["has_schema"]), r["server"], r["tech"],
        )


def build_profiles(sq, valid_ids):
    seen = set()
    for r in sq.execute("select * from profiles order by id desc"):
        bid = r["business_id"]
        if bid is None or bid not in valid_ids or bid in seen:
            continue
        seen.add(bid)
        email, _ = nz.parse_emails(nz.clean(r["email"]))
        yield (
            str(bid), nz.clean(r["name"]), nz.clean(r["tagline"]), nz.clean(r["about"]),
            nz.clean(r["services_json"]) or "[]", nz.clean(r["hours"]),
            nz.clean(r["keywords_json"]) or "[]",
            (nz.parse_phones(nz.clean(r["phone"]))[0]), email,
            nz.clean(r["socials_json"]) or "{}",
            nz.clean(r["primary_color"]), nz.clean(r["logo"]),
            nz.clean(r["source_url"]), nz.clean(r["via"]), nz.clean(r["built_at"]),
        )


def build_outreach_seed(sq, valid_ids):
    """Keep the previous pipeline's scoring; drop its status columns.

    Live pipeline state belongs to `leads`. Importing the old status would
    present stale outcomes as current ones.
    """
    q = """select * from (
             select *, row_number() over (
               partition by business_id order by priority desc, id desc) rn
               from outreach where business_id is not null)
           where rn = 1"""
    for r in sq.execute(q):
        bid = r["business_id"]
        if bid not in valid_ids:
            continue
        yield (
            str(bid), nz.clean(r["priority"]), nz.clean(r["tier"]),
            nz.clean(r["score"]), nz.clean(r["suggested_package"]),
            nz.clean(r["pitch_hook"]), nz.clean(r["top_issues"]),
        )


# ===========================================================================
# staging -> typed tables
# ===========================================================================

def n(col):  # empty string is not a number
    return f"nullif({col}, '')"


PROMOTE = {
    "businesses": f"""
        insert into businesses (
            id, dedup_key, name, name_norm, category, family, city_raw, city,
            locality, state, phone_raw, phone, phone_all, phone_kind,
            whatsapp_url, whatsapp, email, email_all, email_source, website,
            domain, is_builder_site, chain_size, instagram, linkedin, facebook,
            twitter, address, rating, reviews, maps_url, has_website, source,
            channel_mask, channel_count, created_at, updated_at, has_report)
        select id::bigint, dedup_key, name, name_norm, category, family,
               city_raw, city, locality, state, phone_raw, phone,
               coalesce(string_to_array({n('phone_all')}, '{ARR}'), '{{}}'),
               coalesce({n('phone_kind')}, 'none')::phone_kind,
               whatsapp_url, whatsapp, email,
               coalesce(string_to_array({n('email_all')}, '{ARR}'), '{{}}'),
               email_source, website, domain,
               is_builder_site::boolean, chain_size::integer,
               instagram, linkedin, facebook, twitter, address,
               {n('rating')}::numeric(2,1), {n('reviews')}::integer, maps_url,
               has_website::boolean, source,
               channel_mask::integer, channel_count::integer,
               {n('created_at')}::timestamptz, {n('updated_at')}::timestamptz,
               has_report::boolean
          from stg_businesses
        -- DO UPDATE rather than DO NOTHING so the loader is also correct in
        -- upsert mode, when businesses could not be truncated because call
        -- history references it. Re-running must refresh the row, not skip it.
        on conflict (id) do update set
            dedup_key = excluded.dedup_key, name = excluded.name,
            name_norm = excluded.name_norm, category = excluded.category,
            family = excluded.family, city_raw = excluded.city_raw,
            city = excluded.city, locality = excluded.locality,
            state = excluded.state, phone_raw = excluded.phone_raw,
            phone = excluded.phone, phone_all = excluded.phone_all,
            phone_kind = excluded.phone_kind,
            whatsapp_url = excluded.whatsapp_url, whatsapp = excluded.whatsapp,
            email = excluded.email, email_all = excluded.email_all,
            email_source = excluded.email_source, website = excluded.website,
            domain = excluded.domain, is_builder_site = excluded.is_builder_site,
            chain_size = excluded.chain_size, instagram = excluded.instagram,
            linkedin = excluded.linkedin, facebook = excluded.facebook,
            twitter = excluded.twitter, address = excluded.address,
            rating = excluded.rating, reviews = excluded.reviews,
            maps_url = excluded.maps_url, has_website = excluded.has_website,
            source = excluded.source, channel_mask = excluded.channel_mask,
            channel_count = excluded.channel_count,
            updated_at = excluded.updated_at,
            has_report = excluded.has_report""",

    "audits": f"""
        insert into audits (
            business_id, domain, final_url, status, error, score, criticality,
            critical, high, medium, low, issue_count, https, no_viewport,
            missing_title, missing_meta, no_h1, no_schema,
            missing_security_headers, pages_crawled, total_html_bytes,
            css_files, js_files, images, tech, cms_version, top_issues,
            audits_seen, audited_at)
        select s.business_id::bigint, s.domain, s.final_url, s.status, s.error,
               {n('s.score')}::integer, s.criticality,
               {n('s.critical')}::integer, {n('s.high')}::integer,
               {n('s.medium')}::integer, {n('s.low')}::integer,
               {n('s.issue_count')}::integer,
               {n('s.https')}::boolean, {n('s.no_viewport')}::boolean,
               {n('s.missing_title')}::boolean, {n('s.missing_meta')}::boolean,
               {n('s.no_h1')}::boolean, {n('s.no_schema')}::boolean,
               {n('s.missing_security_headers')}::integer,
               {n('s.pages_crawled')}::integer, {n('s.total_html_bytes')}::bigint,
               {n('s.css_files')}::integer, {n('s.js_files')}::integer,
               {n('s.images')}::integer, s.tech, s.cms_version, s.top_issues,
               coalesce({n('s.audits_seen')}::integer, 1),
               {n('s.audited_at')}::timestamptz
          from stg_audits s
          join businesses b on b.id = s.business_id::bigint
        on conflict (business_id) do nothing""",

    "reports": f"""
        insert into reports (
            business_id, report_file, storage_path, capability_score, band,
            measured, unmeasurable, pages_read, critical_gaps, total_gaps,
            present, top_gap, audit_score, issues, critical, reviews, opener,
            point_1, point_2, point_3, total_findings, site_verdict, site_note,
            html_bytes)
        select s.business_id::bigint, s.report_file, s.storage_path,
               {n('s.capability_score')}::integer, s.band::capability_band,
               {n('s.measured')}::integer, {n('s.unmeasurable')}::integer,
               {n('s.pages_read')}::integer, {n('s.critical_gaps')}::integer,
               {n('s.total_gaps')}::integer, {n('s.present')}::integer,
               {n('s.top_gap')}, {n('s.audit_score')}::integer,
               {n('s.issues')}::integer, {n('s.critical')}::integer,
               {n('s.reviews')}::integer,
               s.opener, s.point_1, s.point_2, s.point_3,
               {n('s.total_findings')}::integer,
               {n('s.site_verdict')}::site_verdict, s.site_note,
               {n('s.html_bytes')}::integer
          from stg_reports s
          join businesses b on b.id = s.business_id::bigint
        on conflict (business_id) do nothing""",

    "call_sheet": f"""
        insert into call_sheet (
            business_id, score, issues, critical, reviews, opener, point_1,
            point_2, point_3, total_findings, site_verdict, site_note,
            report_file, has_report)
        select s.business_id::bigint, {n('s.score')}::integer,
               {n('s.issues')}::integer, {n('s.critical')}::integer,
               {n('s.reviews')}::integer, s.opener, s.point_1, s.point_2,
               s.point_3, {n('s.total_findings')}::integer,
               {n('s.site_verdict')}::site_verdict, s.site_note,
               s.report_file, s.has_report::boolean
          from stg_call_sheet s
          join businesses b on b.id = s.business_id::bigint
        on conflict (business_id) do nothing""",

    "web_facts": f"""
        insert into web_facts (
            domain, business_id, matched_count, final_url, status, http_status,
            rendered, crawled_at, title, description, pages, words,
            has_viewport, forms, real_inputs, ctas, images, nav_items, emails,
            phones, whatsapp, schema_types, has_schema, server, tech)
        select s.domain, {n('s.business_id')}::bigint,
               coalesce({n('s.matched_count')}::integer, 1),
               s.final_url, s.status, {n('s.http_status')}::integer,
               {n('s.rendered')}::boolean, {n('s.crawled_at')}::timestamptz,
               s.title, s.description, {n('s.pages')}::integer,
               {n('s.words')}::integer, {n('s.has_viewport')}::boolean,
               {n('s.forms')}::integer, {n('s.real_inputs')}::integer,
               {n('s.ctas')}::integer, {n('s.images')}::integer,
               {n('s.nav_items')}::integer,
               coalesce(string_to_array({n('s.emails')}, '{ARR}'), '{{}}'),
               coalesce(string_to_array({n('s.phones')}, '{ARR}'), '{{}}'),
               s.whatsapp,
               coalesce(string_to_array({n('s.schema_types')}, '{ARR}'), '{{}}'),
               {n('s.has_schema')}::boolean, s.server, s.tech
          from stg_web_facts s
        on conflict (domain) do nothing""",

    "profiles": f"""
        insert into profiles (
            business_id, name, tagline, about, services, hours, keywords,
            phone, email, socials, primary_color, logo, source_url, via, built_at)
        select s.business_id::bigint, s.name, s.tagline, s.about,
               case when s.services  ~ '^\\s*[\\[{{]' then s.services::jsonb  else '[]'::jsonb end,
               s.hours,
               case when s.keywords  ~ '^\\s*[\\[{{]' then s.keywords::jsonb  else '[]'::jsonb end,
               s.phone, s.email,
               case when s.socials   ~ '^\\s*[\\[{{]' then s.socials::jsonb   else '{{}}'::jsonb end,
               s.primary_color, s.logo, s.source_url, s.via,
               {n('s.built_at')}::timestamptz
          from stg_profiles s
          join businesses b on b.id = s.business_id::bigint
        on conflict (business_id) do nothing""",

    "outreach_seed": f"""
        insert into outreach_seed (
            business_id, priority, tier, score, suggested_package, pitch_hook,
            top_issues)
        select s.business_id::bigint, {n('s.priority')}::integer, s.tier,
               {n('s.score')}::integer, s.suggested_package, s.pitch_hook,
               s.top_issues
          from stg_outreach_seed s
          join businesses b on b.id = s.business_id::bigint
        on conflict (business_id) do nothing""",

    "call_queue": f"""
        insert into call_queue (
            day, position, business_id, phone, talking_point, capability_score,
            critical_gaps)
        select s.day::integer, {n('s.position')}::integer,
               s.business_id::bigint, s.phone, s.talking_point,
               {n('s.capability_score')}::integer, {n('s.critical_gaps')}::integer
          from stg_call_queue s
          join businesses b on b.id = s.business_id::bigint
        on conflict (day, business_id) do nothing""",
}

# Truncate order matters: children before parents.
TRUNCATE_ORDER = ["call_queue", "outreach_seed", "profiles", "web_facts",
                  "call_sheet", "reports", "audits", "businesses"]

# Tables the CRM owns. If any of these hold rows, businesses must not be
# truncated, because CASCADE would take call history with it.
OPERATIONAL = ["leads", "activities", "calls", "deals", "meetings", "tasks",
               "do_not_call", "saved_views"]


def clear_imported(conn: psycopg.Connection, want) -> str:
    """Empty the imported tables, reclaiming the space rather than leaking it.

    DELETE leaves every old row behind as dead space that plain VACUUM only marks
    reusable, so a couple of reloads is enough to push a 145 MB table past 300 MB
    and out of a 500 MB free tier. TRUNCATE reclaims immediately.

    businesses is the exception: leads, calls and activities reference it, so it
    is only truncated while those are empty. Once there is real call history the
    loader upserts in place instead, and never risks the FK cascade.
    """
    children = [t for t in TRUNCATE_ORDER if t != "businesses" and want(t)]
    if children:
        conn.execute("truncate " + ", ".join(children))

    mode = "children truncated"
    if want("businesses"):
        live = conn.execute(
            "select " + " + ".join(f"(select count(*) from {t})" for t in OPERATIONAL)
        ).fetchone()[0]
        if live == 0:
            conn.execute("truncate businesses cascade")
            mode += "; businesses truncated (no call history to protect)"
        else:
            mode += (f"; businesses upserted in place "
                     f"({live:,} operational rows preserved)")
    conn.commit()
    return mode


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="",
                    help="comma list: businesses,audits,reports,call_sheet,"
                         "web_facts,profiles,outreach_seed,call_queue")
    args = ap.parse_args()
    wanted = {s.strip() for s in args.only.split(",") if s.strip()}

    def want(name: str) -> bool:
        return not wanted or name in wanted

    t0 = time.time()
    sq = sqlite_connect()
    conn = pg_connect()

    print("\n[1/6] scanning source for derived facts")
    counts, first_by_domain = scan_domains(sq)
    log(f"distinct domains: {len(counts):,}")
    log(f"largest shared domain: {counts.most_common(1)[0] if counts else '-'}")

    rendered_rows, emails_by_domain = ([], {})
    if want("businesses") or want("web_facts"):
        print("\n[2/6] reading crawled sites")
        rendered_rows, emails_by_domain = load_rendered()
        log(f"crawled sites: {len(rendered_rows):,}  with email: {len(emails_by_domain):,}")

    print("\n[3/6] clearing imported tables (operational tables untouched)")
    log(clear_imported(conn, want))

    print("\n[4/6] staging")
    stage_names = [f"stg_{t}" for t in TRUNCATE_ORDER if want(t)]
    make_staging(conn, stage_names)

    if want("businesses"):
        with_report = reportable_ids()
        log(f"reportable business ids: {len(with_report):,}")
        cols = [c.strip().split()[0] for c in STAGING["stg_businesses"].split(",")]
        got = copy_rows(conn, "stg_businesses", cols,
                        build_businesses(sq, counts, emails_by_domain, with_report))
        st = getattr(build_businesses, "stats", Counter())
        log(f"businesses staged: {got:,}")
        log(f"  with phone: {st['with_phone']:,}  with email: {st['with_email']:,} "
            f"(+{st['email_from_web']:,} recovered from the crawl)")
        if st["dropped_non_india"]:
            log(f"  dropped non-India rows: {st['dropped_non_india']:,}")

    valid_ids = {r[0] for r in sq.execute("select id from businesses")}

    def stage(name, rows):
        cols = [c.strip().split()[0] for c in STAGING[f"stg_{name}"].split(",")]
        got = copy_rows(conn, f"stg_{name}", cols, rows)
        log(f"{name} staged: {got:,}")

    if want("audits"):
        stage("audits", build_audits(sq))
    if want("reports"):
        stage("reports", build_reports(valid_ids))
    if want("call_sheet"):
        stage("call_sheet", build_call_sheet(valid_ids))
    if want("web_facts"):
        stage("web_facts", build_web_facts(rendered_rows, first_by_domain, counts))
    if want("profiles"):
        stage("profiles", build_profiles(sq, valid_ids))
    if want("outreach_seed"):
        stage("outreach_seed", build_outreach_seed(sq, valid_ids))
    if want("call_queue"):
        stage("call_queue", build_call_queue(valid_ids))
        if getattr(build_call_queue, "unresolved", 0):
            log(f"  queue rows without a resolvable id: {build_call_queue.unresolved}")

    print("\n[5/6] promoting into typed tables")
    for t in reversed(TRUNCATE_ORDER):
        if not want(t):
            continue
        cur = conn.execute(PROMOTE[t])
        conn.commit()
        log(f"{t}: {cur.rowcount:,} rows")

    for t in stage_names:
        conn.execute(f"drop table if exists {t}")
    conn.commit()

    print("\n[6/6] vacuum, analyze, refresh caches")
    conn.autocommit = True
    for t in TRUNCATE_ORDER:
        # A reload is delete-then-insert, which leaves the old tuples as dead
        # space. On a 500 MB free tier that bloat is the difference between
        # fitting and not, so it is reclaimed here rather than left to autovacuum.
        conn.execute(f"vacuum analyze {t}")

    # The dashboard and the filter sidebar read precomputed aggregates rather
    # than re-counting 230,033 rows per page load. They are only correct if this
    # runs after every load, so it is part of the load, not a separate step
    # someone has to remember.
    got = conn.execute("select public.refresh_stats()").fetchone()[0]
    log(f"stats refreshed in {got.get('ms')} ms")
    log("done")

    row = conn.execute("select * from v_dashboard_counts").fetchone()
    cols = [d.name for d in conn.execute("select * from v_dashboard_counts").description]
    print("\n  --- loaded ---")
    for k, v in zip(cols, row):
        print(f"  {k:<20} {v:,}" if isinstance(v, int) else f"  {k:<20} {v}")

    print(f"\ncompleted in {time.time() - t0:.0f}s")
    conn.close()
    sq.close()


if __name__ == "__main__":
    main()
