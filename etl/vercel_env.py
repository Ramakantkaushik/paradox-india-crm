"""Push the environment variables from .env.local into a Vercel project.

Doing this by hand is nine values across three environments, which is 27 chances
to paste the service-role key into the wrong box. This reads .env.local, works
out the production URL for PUBLIC_BASE_URL, and upserts everything.

Deliberately does NOT upload SUPABASE_DB_URL. That is a direct superuser
connection string, it is only used by the ETL against local source data, and the
deployed app has no reason to hold it.

    set VERCEL_TOKEN=...
    python etl/vercel_env.py --project prj_xxx
    python etl/vercel_env.py --project prj_xxx --dry-run
"""
from __future__ import annotations

import argparse
import os
import pathlib
import sys

import requests
from dotenv import dotenv_values

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.vercel.com"

# What the deployment needs. PUBLIC_BASE_URL is resolved from the project itself
# rather than copied, because in .env.local it is intentionally empty.
UPLOAD = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_PHONE_NUMBER",
    "MY_PHONE_NUMBER",
    "TWILIO_WEBHOOK_SECRET",
]

NEVER_UPLOAD = {"SUPABASE_DB_URL"}

SECRETISH = ("KEY", "TOKEN", "SECRET", "PASSWORD")


def redact(key: str, value: str) -> str:
    if any(s in key.upper() for s in SECRETISH):
        return f"{value[:6]}…{value[-4:]} ({len(value)} chars)" if len(value) > 12 else "set"
    return value


class Vercel:
    def __init__(self, token: str):
        self.s = requests.Session()
        self.s.headers.update({"Authorization": f"Bearer {token}"})
        self.team: str | None = None

    def _q(self, extra: dict | None = None) -> dict:
        q = dict(extra or {})
        if self.team:
            q["teamId"] = self.team
        return q

    def whoami(self) -> str:
        r = self.s.get(f"{API}/v2/user", timeout=30)
        r.raise_for_status()
        u = r.json().get("user", {})
        return u.get("username") or u.get("email") or "unknown"

    def find_project(self, project: str) -> dict:
        """A project may sit under a personal account or a team; try both."""
        r = self.s.get(f"{API}/v9/projects/{project}", timeout=30)
        if r.status_code == 200:
            return r.json()

        teams = self.s.get(f"{API}/v2/teams", timeout=30).json().get("teams", [])
        for t in teams:
            r = self.s.get(
                f"{API}/v9/projects/{project}",
                params={"teamId": t["id"]},
                timeout=30,
            )
            if r.status_code == 200:
                self.team = t["id"]
                print(f"  team: {t.get('slug') or t['id']}")
                return r.json()

        sys.exit(
            f"project {project} not found on this token "
            f"(checked personal account and {len(teams)} team(s))"
        )

    def production_url(self, proj: dict) -> str | None:
        """Prefer a real assigned domain over the auto-generated one."""
        pid = proj["id"]
        r = self.s.get(
            f"{API}/v9/projects/{pid}/domains",
            params=self._q({"production": "true"}),
            timeout=30,
        )
        if r.status_code == 200:
            domains = [
                d["name"]
                for d in r.json().get("domains", [])
                if d.get("verified") and not d.get("gitBranch")
            ]
            # Shortest wins: apex/custom domains are shorter than the long
            # auto-generated project-git-branch-team.vercel.app aliases.
            if domains:
                return f"https://{sorted(domains, key=len)[0]}"

        name = proj.get("name")
        return f"https://{name}.vercel.app" if name else None

    def upsert(self, pid: str, key: str, value: str, dry: bool) -> str:
        if dry:
            return "would set"
        r = self.s.post(
            f"{API}/v10/projects/{pid}/env",
            params=self._q({"upsert": "true"}),
            json={
                "key": key,
                "value": value,
                # 'encrypted' is Vercel's default for values it should not show
                # back. NEXT_PUBLIC_ vars end up in the browser bundle anyway,
                # but there is no benefit to storing them in plaintext.
                "type": "encrypted",
                "target": ["production", "preview", "development"],
            },
            timeout=30,
        )
        if r.status_code in (200, 201):
            return "set"
        return f"FAILED {r.status_code}: {r.text[:160]}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True, help="project id or name")
    ap.add_argument("--token", default=os.environ.get("VERCEL_TOKEN", ""))
    ap.add_argument("--base-url", help="override PUBLIC_BASE_URL")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not args.token:
        sys.exit(
            "No Vercel token. Create one at vercel.com/account/tokens, then\n"
            "  set VERCEL_TOKEN=...   (or pass --token)"
        )

    local = dotenv_values(ROOT / ".env.local")
    v = Vercel(args.token)

    print(f"\n  account: {v.whoami()}")
    proj = v.find_project(args.project)
    pid = proj["id"]
    print(f"  project: {proj.get('name')}  ({pid})")

    base = args.base_url or v.production_url(proj)
    if not base:
        sys.exit("could not work out the production URL; pass --base-url")
    print(f"  public url: {base}")

    values: dict[str, str] = {}
    missing: list[str] = []

    for key in UPLOAD:
        val = (local.get(key) or "").strip()
        if val:
            values[key] = val
        else:
            missing.append(key)

    values["PUBLIC_BASE_URL"] = base

    if missing:
        print(f"\n  not set in .env.local, so skipped: {', '.join(missing)}")
        if "TWILIO_AUTH_TOKEN" in missing:
            print("    TWILIO_AUTH_TOKEN is required before any call can be placed.")

    print(f"\n  {'would upload' if args.dry_run else 'uploading'} "
          f"{len(values)} variables to production, preview and development:\n")
    for key, val in values.items():
        if key in NEVER_UPLOAD:
            continue
        result = v.upsert(pid, key, val, args.dry_run)
        print(f"    {key:<32} {redact(key, val):<34} {result}")

    print(
        "\n  Environment variables apply at build time, so redeploy for them to\n"
        "  take effect:  vercel --prod   (or Redeploy in the dashboard)\n"
        f"\n  Then check:   {base}/api/health\n"
    )


if __name__ == "__main__":
    main()
