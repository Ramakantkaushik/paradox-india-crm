"""Apply supabase/migrations/*.sql to the Supabase Postgres database, in order.

The Supabase CLI would normally do this, but `supabase link` wants Docker for
parts of its workflow and this only needs a Postgres connection. Applied
migrations are recorded so re-running is a no-op.

    python etl/migrate.py            # apply pending
    python etl/migrate.py --status   # list what is applied
    python etl/migrate.py --force 20260819000004_indexes_and_views.sql
"""
from __future__ import annotations

import argparse
import hashlib
import os
import pathlib
import sys

import psycopg
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "supabase" / "migrations"

TRACKING = """
create schema if not exists paradox;
create table if not exists paradox.schema_migrations (
    filename   text primary key,
    checksum   text not null,
    applied_at timestamptz not null default now()
);
"""


def connect() -> psycopg.Connection:
    load_dotenv(ROOT / ".env.local")
    url = os.environ.get("SUPABASE_DB_URL", "").strip()
    if not url:
        sys.exit("SUPABASE_DB_URL is not set in .env.local")
    return psycopg.connect(url, autocommit=False, connect_timeout=20)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--force", action="append", default=[],
                    help="re-apply a migration even if recorded")
    args = ap.parse_args()

    files = sorted(MIGRATIONS.glob("*.sql"))
    if not files:
        sys.exit(f"no migrations found in {MIGRATIONS}")

    with connect() as conn:
        conn.execute(TRACKING)
        conn.commit()

        applied = {
            r[0]: r[1]
            for r in conn.execute(
                "select filename, checksum from paradox.schema_migrations").fetchall()
        }

        if args.status:
            for f in files:
                sql = f.read_text(encoding="utf-8")
                digest = hashlib.sha256(sql.encode()).hexdigest()[:12]
                if f.name not in applied:
                    state = "PENDING"
                elif applied[f.name] != digest:
                    state = "CHANGED since apply"
                else:
                    state = "applied"
                print(f"  {state:<20} {f.name}")
            return

        for f in files:
            sql = f.read_text(encoding="utf-8")
            digest = hashlib.sha256(sql.encode()).hexdigest()[:12]

            if f.name in applied and f.name not in args.force:
                if applied[f.name] != digest:
                    print(f"  ! {f.name} changed since it was applied "
                          f"(use --force {f.name} to re-run)")
                else:
                    print(f"  = {f.name}")
                continue

            print(f"  > {f.name} ... ", end="", flush=True)
            try:
                # No parameters, so psycopg uses the simple query protocol and
                # the whole file runs as one implicit transaction.
                conn.execute(sql)
                conn.execute(
                    """insert into paradox.schema_migrations (filename, checksum)
                       values (%s, %s)
                       on conflict (filename) do update
                         set checksum = excluded.checksum,
                             applied_at = now()""",
                    (f.name, digest),
                )
                conn.commit()
                print("ok")
            except Exception as exc:
                conn.rollback()
                print("FAILED")
                print(f"\n--- {f.name} ---\n{exc}\n")
                sys.exit(1)

    print("\nmigrations up to date")


if __name__ == "__main__":
    main()
