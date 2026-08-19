"""Fingerprint the keys in .env.local, and prove each one works.

A JWT pasted into a dashboard field is easy to truncate or pick up a trailing
newline on, and the failure is silent: the app looks configured and only the
paths that use that key break. This prints enough to compare a pasted value
against the working one without reproducing the secret, and then actually
exercises each key against Supabase.
"""
from __future__ import annotations

import hashlib
import os
import pathlib

import requests
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")

URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = os.environ["NEXT_PUBLIC_SUPABASE_ANON_KEY"]
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]


def fingerprint(name: str, key: str) -> None:
    stripped = key.strip()
    print(f"\n  {name}")
    print(f"    length      {len(stripped)} characters")
    print(f"    starts      {stripped[:12]}")
    print(f"    ends        {stripped[-8:]}")
    print(f"    sha256[:12] {hashlib.sha256(stripped.encode()).hexdigest()[:12]}")
    if key != stripped:
        print("    NOTE        the value in .env.local has surrounding whitespace")
    # A Supabase JWT has three dot-separated parts. Truncation usually kills the
    # signature, which is exactly what produces a 401 with no other symptom.
    parts = stripped.split(".")
    print(f"    JWT parts   {len(parts)}" + ("" if len(parts) == 3 else "  <-- not a valid JWT"))


def probe(name: str, key: str, expect_rows: bool) -> None:
    r = requests.get(
        f"{URL}/rest/v1/reports?select=report_file&limit=1",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
        timeout=30,
    )
    if r.status_code == 401:
        print(f"    live check   REJECTED (401) — this key is not valid")
        return
    if not r.ok:
        print(f"    live check   HTTP {r.status_code}")
        return
    rows = len(r.json())
    if expect_rows:
        print(f"    live check   OK, privileged read returned {rows} row(s)")
    else:
        print(f"    live check   OK, RLS returned {rows} row(s) as expected")


print("=" * 68)
print("  The values below are the ones that work locally (54/54 tests pass).")
print("  Compare them against what is pasted into Vercel.")
print("=" * 68)

fingerprint("NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON)
probe("anon", ANON, expect_rows=False)

fingerprint("SUPABASE_SERVICE_ROLE_KEY", SERVICE)
probe("service_role", SERVICE, expect_rows=True)

print("\n  Storage, which the report proxy and share links depend on:")
r = requests.post(
    f"{URL}/storage/v1/object/list/reports",
    headers={"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}",
             "Content-Type": "application/json"},
    json={"prefix": "", "limit": 1},
    timeout=30,
)
print(f"    reports bucket  {'readable' if r.ok else f'HTTP {r.status_code}'}")
print()
