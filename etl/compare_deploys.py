"""Compare live deployments side by side.

There are currently two, on two different Vercel accounts, and neither was fully
correct — so "is it deployed?" was the wrong question and "which one, configured
how?" was the right one.
"""
from __future__ import annotations

import sys

import requests

URLS = sys.argv[1:] or [
    "https://paradox-india-crm.vercel.app",
    "https://paradox-india-crm-one.vercel.app",
]

for url in URLS:
    print(f"\n{url}")
    try:
        d = requests.get(f"{url.rstrip('/')}/api/health", timeout=30).json()
    except Exception as e:  # noqa: BLE001
        print(f"   unreachable: {e}")
        continue

    db = d.get("database", {})
    call = d.get("calling", {})
    share = d.get("sharing", {})

    print(f"   commit    {d.get('commit')}   region {d.get('region')}")
    print(f"   database  {'OK' if db.get('ok') else 'FAIL — ' + str(db.get('detail'))}")
    print(f"   calling   {'ready' if call.get('ready') else 'missing ' + ','.join(call.get('missing', []))}")
    if share.get("ready"):
        same = share.get("origin", "").rstrip("/") == url.rstrip("/")
        print(f"   sharing   {share.get('origin')}"
              f"{'' if same else '   <-- points at the OTHER deployment'}")
    else:
        print(f"   sharing   not ready — {share.get('detail')}")

    missing = [k for k, v in (d.get("config") or {}).items() if not v]
    if missing:
        print(f"   unset     {', '.join(missing)}")
