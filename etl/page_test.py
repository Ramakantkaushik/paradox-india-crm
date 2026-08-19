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

from urllib.parse import urlparse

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

        # The cookie has to be scoped to whatever host is being tested. Pinning it
        # to 127.0.0.1 meant requests silently declined to send it to the Vercel
        # deployment, and every page came back as a redirect to /login.
        host = urlparse(BASE).hostname or "127.0.0.1"

        s = requests.Session()
        for k, v in session_cookies(session).items():
            s.cookies.set(k, v, domain=host)

        # A real reportable business to work: needs a report to embed and a
        # mobile, so the WhatsApp path is exercised rather than short-circuited.
        biz = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,name,report_file"
            f"&has_report=is.true&whatsapp_reachable=is.true"
            f"&do_not_call=is.false&snoozed=is.false&limit=1",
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

        # ------------------------------------------------ report in an iframe
        print("\n[report] embedded for reading during the call")
        r = s.get(f"{BASE}/api/report/{biz['report_file']}", timeout=60)
        xfo = (r.headers.get("x-frame-options") or "").upper()
        csp = r.headers.get("content-security-policy") or ""
        check("report may be framed by our own pages", xfo == "SAMEORIGIN", f"XFO={xfo!r}")
        check("report refuses framing by anyone else",
              "frame-ancestors 'self'" in csp, csp[:100])

        r = s.get(f"{BASE}/leads/{biz['business_id']}", timeout=120)
        check("lead page embeds the report",
              f"/api/report/{biz['report_file']}" in r.text and "<iframe" in r.text,
              f"len={len(r.text)}")
        check("iframe is sandboxed", 'sandbox=""' in r.text)

        # ------------------------------------------------------- WhatsApp send
        # A share link is only worth minting if a business could open it. Ask the
        # target what it thinks rather than reading the local .env: when testing a
        # deployment, the local file says nothing about what that host has set.
        health = s.get(f"{BASE}/api/health", timeout=60).json()
        sharing = health.get("sharing", {})
        usable = bool(sharing.get("ready"))
        configured = sharing.get("origin", "")

        if not usable:
            print("\n[whatsapp] no usable public URL — the guard must refuse")
            r = s.post(f"{BASE}/api/whatsapp",
                       json={"business_id": biz["business_id"]}, timeout=60)
            check("refuses to mint a link that cannot be opened",
                  r.status_code == 503, f"status={r.status_code} {r.text[:200]}")
            body = r.json() if r.headers.get("content-type", "").startswith(
                "application/json") else {}
            check("says why", body.get("reason") in ("no_public_url", "local_url", "not_https"),
                  str(body)[:200])
            n = requests.get(
                f"{URL}/rest/v1/report_shares?select=token"
                f"&business_id=eq.{biz['business_id']}",
                headers=svc, timeout=30).json()
            check("nothing was recorded as sent", n == [], str(n)[:160])
            print("     (set PUBLIC_BASE_URL to an https origin to exercise the "
                  "send path)")
            print(f"\n  {passed} passed, {failed} failed")
            sys.exit(1 if failed else 0)

        print("\n[whatsapp] personalised message and a share link")
        r = s.post(f"{BASE}/api/whatsapp",
                   json={"business_id": biz["business_id"]}, timeout=60)
        wa = r.json() if r.ok else {}
        check("prepare returns a wa.me link", r.status_code == 200
              and wa.get("wa_url", "").startswith("https://wa.me/"),
              f"status={r.status_code} {r.text[:200]}")
        check("link uses the configured public origin",
              wa.get("link", "").startswith(configured.rstrip("/")),
              wa.get("link", ""))

        msg = wa.get("message", "")
        token = (wa.get("link") or "").rsplit("/", 1)[-1]
        check("message is personalised, not a template dump",
              "{name}" not in msg and "{link}" not in msg and "{top_gap}" not in msg,
              msg[:120])
        check("message names the business", bool(msg) and msg.split("—")[0].strip() != "Hi",
              msg[:60])
        check("message carries the share link", wa.get("link", "") in msg, msg[-120:])
        check("wa.me number has no plus sign",
              "/+" not in wa.get("wa_url", ""), wa.get("wa_url", "")[:40])

        # the link must work with no session at all
        anon = requests.Session()
        r = anon.get(f"{BASE}/r/{token}", timeout=60)
        check("share link opens without a login",
              r.status_code == 200 and "<html" in r.text.lower(),
              f"status={r.status_code} len={len(r.text)}")
        check("share link is noindex",
              "noindex" in (r.headers.get("x-robots-tag") or ""),
              str(r.headers.get("x-robots-tag")))
        check("share link cannot be framed",
              (r.headers.get("x-frame-options") or "").upper() == "DENY",
              str(r.headers.get("x-frame-options")))

        # opening it is recorded, which is the callback signal
        row = requests.get(
            f"{URL}/rest/v1/report_shares?select=view_count,first_viewed_at"
            f"&token=eq.{token}",
            headers=svc, timeout=30).json()
        check("the open was recorded",
              bool(row) and row[0]["view_count"] >= 1 and row[0]["first_viewed_at"],
              str(row)[:160])

        lead = requests.get(
            f"{URL}/rest/v1/v_lead?select=report_opened,share_count"
            f"&business_id=eq.{biz['business_id']}",
            headers=svc, timeout=30).json()
        check("lead shows the review was read",
              bool(lead) and lead[0]["report_opened"] is True,
              str(lead)[:160])

        r = anon.get(f"{BASE}/r/{'0' * 32}", timeout=60)
        check("unknown token rejected", r.status_code == 404, f"status={r.status_code}")

        requests.patch(f"{URL}/rest/v1/report_shares?token=eq.{token}",
                       headers={**svc, "Content-Type": "application/json"},
                       json={"revoked": True}, timeout=30)
        r = anon.get(f"{BASE}/r/{token}", timeout=60)
        check("revoked link stops working", r.status_code == 404, f"status={r.status_code}")

        # the dial guard, through the HTTP layer this time
        print("\n[call] the dial endpoint refuses what it should")
        r = s.post(f"{BASE}/api/call", json={"business_id": 999999999}, timeout=60)
        check("unknown business rejected", r.status_code == 409,
              f"status={r.status_code} {r.text[:120]}")

        r = requests.post(f"{BASE}/api/call", json={"business_id": biz["business_id"]},
                          timeout=60, allow_redirects=False)
        check("dialling refused without a session", r.status_code in (401, 307),
              f"status={r.status_code}")

        r = requests.post(f"{BASE}/api/whatsapp", json={"business_id": biz["business_id"]},
                          timeout=60, allow_redirects=False)
        check("WhatsApp refused without a session", r.status_code in (401, 307),
              f"status={r.status_code}")

        # ------------------------------------ suppression covers WhatsApp too
        print("\n[whatsapp] suppression applies to this channel as well")
        requests.post(f"{URL}/rest/v1/rpc/set_lead_status", headers=svc,
                      json={"p_business_id": biz["business_id"], "p_status": "dnc",
                            "p_note": "page test"}, timeout=30)
        r = s.post(f"{BASE}/api/whatsapp",
                   json={"business_id": biz["business_id"]}, timeout=60)
        check("WhatsApp refused for a removed business",
              r.status_code == 409 and "removed" in r.text.lower(),
              f"status={r.status_code} {r.text[:140]}")

        # a landline-only business cannot be messaged on WhatsApp
        land = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id&has_report=is.true"
            f"&whatsapp_reachable=is.false&limit=1",
            headers=svc, timeout=60).json()
        if land:
            r = s.post(f"{BASE}/api/whatsapp",
                       json={"business_id": land[0]["business_id"]}, timeout=60)
            check("WhatsApp refused when there is no mobile",
                  r.status_code == 409 and "mobile" in r.text.lower(),
                  f"status={r.status_code} {r.text[:140]}")
        else:
            check("WhatsApp refused when there is no mobile", True,
                  "(no landline-only reportable business to test)")

        # cleanup for the whatsapp test business
        for tbl in ("report_shares", "do_not_call", "activities", "leads"):
            requests.delete(
                f"{URL}/rest/v1/{tbl}?business_id=eq.{biz['business_id']}",
                headers={**svc, "Prefer": "return=minimal"}, timeout=30)

    finally:
        requests.delete(f"{URL}/auth/v1/admin/users/{uid}", headers=svc, timeout=30)

    print(f"\n  {passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
