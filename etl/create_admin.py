"""Create the admin account.

The project has email confirmation enabled (mailer_autoconfirm=false), so signing
up through the UI sends a confirmation mail and does not produce a usable
session — and Supabase's built-in SMTP is rate limited to a couple of messages an
hour. Creating the account through the admin API with email_confirm=true sidesteps
that: the account is usable immediately.

The trigger on auth.users mirrors it into `agents`, and the first account created
becomes the admin.

    python etl/create_admin.py you@example.com
    python etl/create_admin.py you@example.com --password 'chosen password'
"""
from __future__ import annotations

import argparse
import os
import pathlib
import secrets
import sys

import requests
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")

URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
svc = {"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("email")
    ap.add_argument("--password")
    ap.add_argument("--name")
    args = ap.parse_args()

    password = args.password or secrets.token_urlsafe(16)
    generated = args.password is None

    existing = requests.get(
        f"{URL}/rest/v1/agents?select=email,role", headers=svc, timeout=30
    ).json()

    r = requests.post(
        f"{URL}/auth/v1/admin/users",
        headers=svc,
        json={
            "email": args.email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"full_name": args.name or args.email.split("@")[0]},
        },
        timeout=30,
    )

    if r.status_code not in (200, 201):
        print(f"failed: {r.status_code} {r.text[:300]}")
        sys.exit(1)

    uid = r.json()["id"]
    agent = requests.get(
        f"{URL}/rest/v1/agents?select=email,role,full_name&id=eq.{uid}",
        headers=svc,
        timeout=30,
    ).json()

    print(f"\n  created {args.email}")
    print(f"  role:   {agent[0]['role'] if agent else 'unknown'}"
          f"{'  (first account, so admin)' if not existing else ''}")
    if generated:
        print(f"  password: {password}")
        print("\n  Change it from Supabase -> Authentication -> Users, or re-run "
              "this with --password.")
    print("\n  Sign in at /login.")


if __name__ == "__main__":
    main()
