"""Render the authenticated pages against the live database.

The smoke test proves the data layer. This proves the pages that read it, which
is where a wrong column name or a null that was not handled actually shows up.

Signs in through the Supabase auth API and hands Next the session in the cookie
format @supabase/ssr expects ("base64-" + base64 of the session JSON, split at
3180 characters), so the server components run exactly as they would for a real
signed-in agent.

    python etl/page_test.py [base_url]
"""
from __future__ import annotations

import base64
import json
import os
import pathlib
import re
import secrets
import sys

import requests
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3001").rstrip("/")
URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = os.environ["NEXT_PUBLIC_SUPABASE_ANON_KEY"]
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
REF = re.sub(r"^https?://", "", URL).split(".")[0]

MAX_CHUNK = 3180
svc = {"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"}

passed = failed = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global passed, failed
    if ok:
        passed += 1
        print(f"  PASS  {name}")
    else:
        failed += 1
        print(f"  FAIL  {name}  {detail}")


def session_cookies(session: dict) -> dict[str, str]:
    raw = "base64-" + base64.b64encode(
        json.dumps(session, separators=(",", ":")).encode()
    ).decode()
    name = f"sb-{REF}-auth-token"
    if len(raw) <= MAX_CHUNK:
        return {name: raw}
    return {
        f"{name}.{i}": raw[i * MAX_CHUNK : (i + 1) * MAX_CHUNK]
        for i in range((len(raw) + MAX_CHUNK - 1) // MAX_CHUNK)
    }


def main() -> None:
    email = f"page-{secrets.token_hex(4)}@paradox.test"
    password = secrets.token_urlsafe(18)

    r = requests.post(
        f"{URL}/auth/v1/admin/users",
        headers=svc,
        json={"email": email, "password": password, "email_confirm": True},
        timeout=30,
    )
    if r.status_code not in (200, 201):
        sys.exit(f"could not create test agent: {r.status_code} {r.text[:200]}")
    uid = r.json()["id"]

    try:
        session = requests.post(
            f"{URL}/auth/v1/token?grant_type=password",
            headers={"apikey": ANON},
            json={"email": email, "password": password},
            timeout=30,
        ).json()

        s = requests.Session()
        for k, v in session_cookies(session).items():
            s.cookies.set(k, v, domain="127.0.0.1")

        # a real reportable business to open the detail page on
        biz = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,name,report_file"
            f"&has_report=is.true&phone=not.is.null&limit=1",
            headers=svc,
            timeout=30,
        ).json()[0]

        # Counts render with Indian lakh grouping, so 230033 is "2,30,033" and
        # not "230,033". That is deliberate: the operator is reading these
        # numbers in India.
        pages = [
            ("dashboard", "/dashboard",
             ["Businesses", "With a report", "2,30,033", "7,449"]),
            ("leads", "/leads", ["of 2,30,033", "Filters", "Business", "Biggest gap"]),
            ("leads filtered", "/leads?report=yes&bands=critical&channels=phone",
             ["Filters", "match"]),
            ("leads search", "/leads?q=cafe", ["Filters"]),
            ("lead detail", f"/leads/{biz['business_id']}",
             ["Call", "Contact", "Timeline", "Update"]),
            ("queue", "/queue", ["Dialling plan", "Day 1"]),
            ("calls", "/calls", ["Call log"]),
            ("reports", "/reports", ["Reports generated", "7,449", "Every report"]),
            ("settings", "/settings", ["Calling limits", "Twilio", "Data loaded"]),
        ]

        print(f"\n[pages] rendering as a signed-in agent against {BASE}")
        for name, path, needles in pages:
            try:
                r = s.get(f"{BASE}{path}", timeout=120, allow_redirects=False)
            except requests.RequestException as e:
                check(name, False, f"{type(e).__name__}")
                continue

            if r.status_code != 200:
                check(name, False, f"status={r.status_code} loc={r.headers.get('location')}")
                continue

            body = r.text
            missing = [x for x in needles if x not in body]
            # A Next error page still returns 200, so the absence of expected
            # content is the only reliable signal that a page actually rendered.
            broke = "Application error" in body or "digest" in body[:2000]
            check(name, not missing and not broke,
                  f"missing={missing} error_page={broke} len={len(body)}")

        # the report proxy: private bucket, served only to a signed-in agent
        print("\n[reports] the page the business received")
        r = s.get(f"{BASE}/api/report/{biz['report_file']}", timeout=120,
                  allow_redirects=False)
        check("report proxies through the app",
              r.status_code == 200 and "<html" in r.text.lower(),
              f"status={r.status_code} len={len(r.text)}")
        check("report is served with a script-free CSP",
              "default-src 'none'" in (r.headers.get("content-security-policy") or ""),
              str(r.headers.get("content-security-policy"))[:80])

        r = requests.get(f"{BASE}/api/report/{biz['report_file']}", timeout=60,
                         allow_redirects=False)
        check("report refused without a session", r.status_code in (401, 307),
              f"status={r.status_code}")

        # CSV export honours the same filters as the screen
        print("\n[export] CSV")
        r = s.get(f"{BASE}/api/leads/export?report=yes&bands=critical", timeout=180)
        head = r.text[:200]
        check("export returns CSV",
              r.status_code == 200 and "business_id,name,category" in head,
              f"status={r.status_code} head={head[:90]}")
        check("export is BOM-prefixed for Excel", r.text.startswith("\ufeff"),
              repr(r.text[:6]))
        rows = [ln for ln in r.text.splitlines() if ln.strip()]
        check("export has rows", len(rows) > 1, f"lines={len(rows)}")

        # the dial guard, through the HTTP layer this time
        print("\n[call] the dial endpoint refuses what it should")
        r = s.post(f"{BASE}/api/call", json={"business_id": 999999999}, timeout=60)
        check("unknown business rejected", r.status_code == 409,
              f"status={r.status_code} {r.text[:120]}")

        r = requests.post(f"{BASE}/api/call", json={"business_id": biz["business_id"]},
                          timeout=60, allow_redirects=False)
        check("dialling refused without a session", r.status_code in (401, 307),
              f"status={r.status_code}")

    finally:
        requests.delete(f"{URL}/auth/v1/admin/users/{uid}", headers=svc, timeout=30)

    print(f"\n  {passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
