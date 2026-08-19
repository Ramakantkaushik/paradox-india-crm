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
    svc = d.get("service_role", {})
    store = d.get("storage", {})
    call = d.get("calling", {})
    share = d.get("sharing", {})

    def line(label: str, probe: dict) -> str:
        return (f"   {label:<9} "
                f"{'OK' if probe.get('ok') else 'FAIL — ' + str(probe.get('detail'))}")

    print(f"   commit    {d.get('commit')}   region {d.get('region')}"
          f"   {'READY' if d.get('ready') else 'NOT READY'}")
    print(line("database", db))
    # These two are why the anon key being right was not enough: the report proxy
    # and the public share link both run as the service role.
    print(line("service", svc))
    print(line("storage", store))
    if call.get("missing"):
        print(f"   calling   FAIL — missing {','.join(call['missing'])}")
    else:
        creds = call.get("credentials", {})
        print(f"   calling   {'OK' if call.get('ready') else 'FAIL'} — "
              f"{creds.get('detail', 'not checked')}")
    if share.get("ready"):
        same = share.get("origin", "").rstrip("/") == url.rstrip("/")
        print(f"   sharing   {share.get('origin')}"
              f"{'' if same else '   <-- points at the OTHER deployment'}")
    else:
        print(f"   sharing   not ready — {share.get('detail')}")

    missing = [k for k, v in (d.get("config") or {}).items() if not v]
    if missing:
        print(f"   unset     {', '.join(missing)}")
