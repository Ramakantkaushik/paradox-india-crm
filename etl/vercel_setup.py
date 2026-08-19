"""Configure and deploy to Vercel through the CLI.

Why the CLI rather than the API: the CLI is already authenticated as whichever
account you logged in with, so there is no token to create and — more usefully —
no way to end up pushing to a project on a different account than the one you are
looking at. It also does not need the GitHub connection to work, which is what
fails when the Vercel login and the repo owner are different accounts.

    npx vercel login          # pick the account you actually want
    npx vercel link           # create or attach the project

    python etl/vercel_setup.py --check          # what would happen
    python etl/vercel_setup.py                  # push env vars
    python etl/vercel_setup.py --deploy         # push env vars, then deploy

PUBLIC_BASE_URL is worked out from the linked project, so the share links point at
the real deployment rather than localhost.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import shutil
import subprocess
import sys

import requests
from dotenv import dotenv_values

ROOT = pathlib.Path(__file__).resolve().parent.parent
TARGETS = ["production", "preview", "development"]

# SUPABASE_DB_URL is deliberately absent: it is a direct superuser connection
# string used only by the ETL against local source data. The deployed app has no
# reason to hold it, and a leaked pooler credential is worse than a leaked
# service-role key because it bypasses PostgREST entirely.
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

REQUIRED_TO_RUN = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]
REQUIRED_TO_CALL = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN",
                    "TWILIO_PHONE_NUMBER", "MY_PHONE_NUMBER"]

SECRETISH = ("KEY", "TOKEN", "SECRET", "PASSWORD")


def redact(key: str, value: str) -> str:
    if any(s in key.upper() for s in SECRETISH) and len(value) > 12:
        return f"{value[:6]}…{value[-4:]} ({len(value)} chars)"
    return value


def vercel_cmd() -> list[str]:
    """Prefer a global install, fall back to npx."""
    exe = shutil.which("vercel")
    if exe:
        return [exe]
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npx:
        sys.exit("Neither vercel nor npx is on PATH. Install Node, then retry.")
    return [npx, "--yes", "vercel"]


VERCEL = vercel_cmd()


def run(args: list[str], stdin: str | None = None, quiet: bool = False):
    return subprocess.run(
        VERCEL + args,
        input=stdin,
        capture_output=True,
        text=True,
        cwd=ROOT,
        shell=False,
    )


def whoami() -> str | None:
    r = run(["whoami"])
    return r.stdout.strip() if r.returncode == 0 else None


def linked_project() -> dict | None:
    """.vercel/project.json is written by `vercel link`."""
    p = ROOT / ".vercel" / "project.json"
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def serves_this_app(url: str) -> bool:
    """Does this hostname actually serve *this* app?

    /api/health answers without a session and returns a known shape. Checking it
    is the only reliable test. Two cheaper ideas both failed:
      - assuming <project>.vercel.app: that name was taken by another account,
        so Vercel assigned paradox-india-crm-one.vercel.app instead;
      - parsing `vercel alias ls` by name prefix: deployment hostnames are
        truncated, so 'paradox-india-crm' had to be matched loosely, which then
        matched a *different* project and returned audits.theparadox.online.
    A PUBLIC_BASE_URL pointing at the wrong host sends every share link to a
    stranger's site, so this is worth an HTTP request.
    """
    try:
        r = requests.get(f"{url.rstrip('/')}/api/health", timeout=15)
    except requests.RequestException:
        return False
    if r.status_code not in (200, 503):
        return False
    try:
        body = r.json()
    except ValueError:
        return False
    return isinstance(body, dict) and "config" in body and "database" in body


def production_url(project_name: str) -> tuple[str, str]:
    """Return (url, how_it_was_found), verifying before trusting."""
    candidates: list[str] = [f"{project_name}.vercel.app"]

    r = run(["alias", "ls"])
    if r.returncode == 0:
        for line in r.stdout.splitlines():
            cols = line.split()
            if len(cols) >= 2 and "." in cols[1]:
                candidates.append(cols[1])

    # Shortest first: custom domains and plain project aliases beat the long
    # team-scoped hostnames, which can also sit behind Vercel Authentication and
    # would ask the recipient of a share link to log in.
    seen: set[str] = set()
    ordered = [c for c in sorted(set(candidates), key=len) if not (c in seen or seen.add(c))]

    for host in ordered:
        url = f"https://{host}"
        if serves_this_app(url):
            return url, "verified against /api/health"

    return "", "not found"


def set_var(key: str, value: str, check_only: bool) -> str:
    if check_only:
        return "would set"

    results = []
    for target in TARGETS:
        # Remove first: `env add` on an existing key errors rather than replacing,
        # and a stale value is exactly the bug this script exists to avoid.
        run(["env", "rm", key, target, "--yes"])
        r = run(["env", "add", key, target], stdin=value)
        if r.returncode != 0:
            err = (r.stderr or r.stdout).strip().splitlines()
            results.append(f"{target}:FAILED {err[-1][:70] if err else ''}")
    return "set" if not results else " ".join(results)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="show, change nothing")
    ap.add_argument("--deploy", action="store_true", help="deploy to production after")
    ap.add_argument("--base-url", help="override PUBLIC_BASE_URL")
    args = ap.parse_args()

    who = whoami()
    if not who:
        sys.exit(
            "Not logged in to Vercel.\n"
            "  npx vercel login       <- choose the account you want to deploy to\n"
            "  npx vercel link        <- create or attach the project\n"
            "then run this again."
        )
    print(f"\n  vercel account: {who}")

    proj = linked_project()
    if not proj:
        sys.exit(
            "This folder is not linked to a Vercel project.\n"
            "  npx vercel link\n"
            "Pick 'create a new project' if the old one is on the wrong account."
        )

    name = proj.get("projectName") or proj.get("name") or ""
    print(f"  project:        {name or proj.get('projectId')}")
    print(f"  project id:     {proj.get('projectId')}")
    if proj.get("orgId"):
        print(f"  org id:         {proj.get('orgId')}")

    local = dotenv_values(ROOT / ".env.local")

    if args.base_url:
        base, how = args.base_url, "given"
    else:
        print("  resolving the public URL …")
        base, how = production_url(name)
        if not base:
            sys.exit(
                "Could not find a hostname that serves this app.\n"
                "On a first deploy there is nothing to verify against yet, so:\n"
                "  1. npx vercel --prod --yes\n"
                "  2. note the 'Aliased' URL it prints\n"
                "  3. python etl/vercel_setup.py --base-url https://that-url --deploy\n"
                "PUBLIC_BASE_URL must be right before any WhatsApp send: a wrong\n"
                "one points every share link at somebody else's site."
            )

    values: dict[str, str] = {}
    missing: list[str] = []
    for key in UPLOAD:
        val = (local.get(key) or "").strip()
        if val:
            values[key] = val
        else:
            missing.append(key)

    # Set from the project, not copied: in .env.local it is intentionally empty so
    # that local runs refuse to send share links pointing at localhost.
    values["PUBLIC_BASE_URL"] = base

    print(f"  public url:     {base}   ({how})\n")

    blocking = [k for k in REQUIRED_TO_RUN if k in missing]
    if blocking:
        sys.exit(
            f"Cannot deploy: {', '.join(blocking)} missing from .env.local.\n"
            "Without these every page returns a configuration error."
        )

    for key, val in values.items():
        result = set_var(key, val, args.check)
        print(f"    {key:<32} {redact(key, val):<36} {result}")

    if missing:
        print(f"\n  Not in .env.local, so not uploaded: {', '.join(missing)}")
        cant_call = [k for k in REQUIRED_TO_CALL if k in missing]
        if cant_call:
            print(f"    Calling stays disabled until these are set: {', '.join(cant_call)}")
            if "TWILIO_AUTH_TOKEN" in cant_call:
                print("    TWILIO_AUTH_TOKEN: Twilio Console -> Account Info -> Auth Token.")
            print("    Add them to .env.local and re-run this script.")

    if args.check:
        print("\n  --check: nothing was changed.")
        return

    if args.deploy:
        print("\n  deploying to production …")
        r = run(["--prod", "--yes"])
        out = (r.stdout or "") + (r.stderr or "")
        print("\n".join("    " + ln for ln in out.strip().splitlines()[-12:]))
        if r.returncode != 0:
            sys.exit("\n  deploy failed — see the output above")
    else:
        print("\n  Environment variables apply at build time, so redeploy now:")
        print("    npx vercel --prod")

    print(f"\n  Then check:  {base}/api/health")
    print("  It reports which variables are set (never their values), whether")
    print("  Postgres is reachable, and whether calling and sharing are ready.\n")


if __name__ == "__main__":
    main()
