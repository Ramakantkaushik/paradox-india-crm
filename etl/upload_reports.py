"""Upload the generated report pages to the Supabase Storage 'reports' bucket.

The HTML is not kept in Postgres: 7,449 files come to about 107 MB, and the
database is already at 359 MB of a 500 MB free tier. Storage has its own 1 GB
allowance and this is static content that is only ever served whole.

Resumable — objects already present are skipped, so an interrupted run can be
repeated without re-sending everything.

    python etl/upload_reports.py
    python etl/upload_reports.py --force      # re-upload everything
    python etl/upload_reports.py --workers 12
"""
from __future__ import annotations

import argparse
import os
import pathlib
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import psycopg
import requests
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORTS_DIR = ROOT / "reports"
BUCKET = "reports"

load_dotenv(ROOT / ".env.local")
SUPA_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
DB_URL = os.environ.get("SUPABASE_DB_URL", "")

if not (SUPA_URL and SERVICE_KEY and DB_URL):
    sys.exit("NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and "
             "SUPABASE_DB_URL must all be set in .env.local")

# The bucket is private and has no client write policy, so uploads must use the
# service role. That key bypasses RLS entirely; it stays on this machine.
HEADERS = {"Authorization": f"Bearer {SERVICE_KEY}", "apikey": SERVICE_KEY}

lock = threading.Lock()
done = 0
failed: list[tuple[str, str]] = []


def existing_objects(session: requests.Session) -> set[str]:
    """List what is already uploaded, 1000 at a time."""
    found: set[str] = set()
    offset = 0
    while True:
        r = session.post(
            f"{SUPA_URL}/storage/v1/object/list/{BUCKET}",
            headers=HEADERS,
            json={"prefix": "", "limit": 1000, "offset": offset,
                  "sortBy": {"column": "name", "order": "asc"}},
            timeout=60,
        )
        if r.status_code != 200:
            print(f"  could not list bucket ({r.status_code}): {r.text[:200]}")
            return found
        batch = r.json()
        if not batch:
            break
        for obj in batch:
            if obj.get("name"):
                found.add(obj["name"])
        if len(batch) < 1000:
            break
        offset += len(batch)
    return found


def upload_one(session: requests.Session, path: pathlib.Path, total: int) -> None:
    global done
    try:
        body = path.read_bytes()
        r = session.post(
            f"{SUPA_URL}/storage/v1/object/{BUCKET}/{path.name}",
            headers={**HEADERS,
                     "Content-Type": "text/html",
                     "cache-control": "max-age=3600",
                     "x-upsert": "true"},
            data=body,
            timeout=120,
        )
        if r.status_code not in (200, 201):
            with lock:
                failed.append((path.name, f"{r.status_code} {r.text[:120]}"))
    except requests.RequestException as exc:
        with lock:
            failed.append((path.name, type(exc).__name__))
    finally:
        with lock:
            done += 1
            if done % 250 == 0 or done == total:
                print(f"  {done:,}/{total:,}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    if not REPORTS_DIR.is_dir():
        sys.exit(f"not found: {REPORTS_DIR}")

    # Only upload files the database actually references. There is one stray
    # HTML file on disk that no report row points at.
    with psycopg.connect(DB_URL, connect_timeout=30) as conn:
        wanted = {r[0] for r in conn.execute("select report_file from reports")}
    print(f"  reports referenced by the database: {len(wanted):,}")

    files = [REPORTS_DIR / name for name in sorted(wanted)]
    missing = [f.name for f in files if not f.exists()]
    files = [f for f in files if f.exists()]
    if missing:
        print(f"  referenced but not on disk: {len(missing)}  e.g. {missing[:3]}")

    session = requests.Session()
    session.mount("https://", requests.adapters.HTTPAdapter(
        pool_connections=args.workers, pool_maxsize=args.workers, max_retries=3))

    if not args.force:
        print("  checking what is already uploaded ...")
        have = existing_objects(session)
        before = len(files)
        files = [f for f in files if f.name not in have]
        print(f"  already uploaded: {before - len(files):,}   to send: {len(files):,}")

    if not files:
        print("  nothing to do")
    else:
        mb = sum(f.stat().st_size for f in files) / 1_048_576
        print(f"  uploading {len(files):,} files ({mb:.0f} MB) "
              f"with {args.workers} workers")
        t0 = time.time()
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = [pool.submit(upload_one, session, f, len(files)) for f in files]
            for _ in as_completed(futures):
                pass
        print(f"  sent in {time.time() - t0:.0f}s")

    if failed:
        print(f"\n  {len(failed)} failed:")
        for name, why in failed[:15]:
            print(f"    {name}: {why}")
        print("  re-run to retry the failures")

    # storage_path is what the app resolves to a signed URL.
    with psycopg.connect(DB_URL, connect_timeout=30) as conn:
        conn.execute("update reports set storage_path = report_file "
                     "where storage_path is distinct from report_file")
        conn.commit()
        n = conn.execute("select count(*) from reports where storage_path is not null").fetchone()[0]
    print(f"\n  storage_path set on {n:,} report rows")


if __name__ == "__main__":
    main()
