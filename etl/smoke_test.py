"""End-to-end check of the deployed database: auth, RLS, the filter surface and
the calling guard rails.

Creates a throwaway agent, exercises the API as that agent, then deletes it, so
no test credentials are left behind and the first real sign-up still becomes the
admin.

    python etl/smoke_test.py
"""
from __future__ import annotations

import json
import os
import pathlib
import secrets
import sys
from urllib.parse import quote

import requests
from dotenv import load_dotenv

ROOT = pathlib.Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")

URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = os.environ["NEXT_PUBLIC_SUPABASE_ANON_KEY"]
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

EMAIL = f"smoke-{secrets.token_hex(4)}@paradox.test"
PASSWORD = secrets.token_urlsafe(18)

passed, failed = 0, 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global passed, failed
    if ok:
        passed += 1
        print(f"  PASS  {name}")
    else:
        failed += 1
        print(f"  FAIL  {name}  {detail}")


def main() -> None:
    svc = {"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"}

    # ---------------------------------------------------------------- anon
    print("\n[RLS] anonymous access")
    r = requests.get(
        f"{URL}/rest/v1/businesses?select=id&limit=1",
        headers={"apikey": ANON, "Authorization": f"Bearer {ANON}"},
        timeout=30,
    )
    body = r.text[:120]
    check(
        "anon cannot read businesses",
        r.status_code in (401, 403) or r.json() == [],
        f"status={r.status_code} body={body}",
    )

    # ------------------------------------------------------------ make agent
    print("\n[auth] create a throwaway agent")
    r = requests.post(
        f"{URL}/auth/v1/admin/users",
        headers={**svc, "Content-Type": "application/json"},
        json={"email": EMAIL, "password": PASSWORD, "email_confirm": True},
        timeout=30,
    )
    check("user created", r.status_code in (200, 201), f"{r.status_code} {r.text[:200]}")
    if r.status_code not in (200, 201):
        sys.exit(1)
    user_id = r.json()["id"]

    try:
        # the trigger on auth.users should have mirrored it into agents
        r = requests.get(
            f"{URL}/rest/v1/agents?select=id,email,role&id=eq.{user_id}",
            headers=svc,
            timeout=30,
        )
        rows = r.json()
        check("agents row created by trigger", len(rows) == 1, str(rows)[:200])

        # ------------------------------------------------------------ sign in
        r = requests.post(
            f"{URL}/auth/v1/token?grant_type=password",
            headers={"apikey": ANON, "Content-Type": "application/json"},
            json={"email": EMAIL, "password": PASSWORD},
            timeout=30,
        )
        check("sign in", r.status_code == 200, r.text[:200])
        token = r.json()["access_token"]
        auth = {"apikey": ANON, "Authorization": f"Bearer {token}"}

        # ------------------------------------------------------- read model
        print("\n[data] the imported read model")
        r = requests.get(
            f"{URL}/rest/v1/v_dashboard_counts?select=*",
            headers=auth,
            timeout=60,
        )
        counts = r.json()[0] if r.status_code == 200 and r.json() else {}
        check("dashboard counts readable", r.status_code == 200, r.text[:200])
        check("230,033 businesses", counts.get("businesses_total") == 230033,
              str(counts.get("businesses_total")))
        check("7,449 reports", counts.get("reports_total") == 7449,
              str(counts.get("reports_total")))
        check("400 queue rows open", counts.get("queue_open") == 400,
              str(counts.get("queue_open")))

        # ------------------------------------------------------------ filters
        print("\n[filters] the surface the UI drives")
        cases = [
            ("has a report", "v_lead?select=business_id&has_report=is.true&limit=1", 1),
            ("no report", "v_lead?select=business_id&has_report=is.false&limit=1", 1),
            ("weak sites", "v_lead?select=business_id&band=in.(critical,weak)&limit=1", 1),
            ("mobile only", "v_lead?select=business_id&phone_kind=eq.mobile&limit=1", 1),
            ("has email channel", "v_lead?select=business_id&has_email=is.true&limit=1", 1),
            ("has whatsapp", "v_lead?select=business_id&has_whatsapp=is.true&limit=1", 1),
            ("queue day 1", "v_lead?select=business_id&queue_day=eq.1&limit=1", 1),
            ("state filter", "v_lead?select=business_id&state=eq.Maharashtra&limit=1", 1),
            ("name search", "v_lead?select=business_id&name_norm=ilike.*cafe*&limit=1", 1),
            ("excludes DNC by default", "v_lead?select=business_id&do_not_call=is.false&limit=1", 1),
        ]
        for label, path, want in cases:
            r = requests.get(f"{URL}/rest/v1/{path}", headers=auth, timeout=60)
            got = len(r.json()) if r.status_code == 200 else -1
            check(label, got >= want, f"status={r.status_code} rows={got} {r.text[:120]}")

        # exact count, the number behind "N of 230,033"
        r = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id&has_report=is.true",
            headers={**auth, "Prefer": "count=exact", "Range": "0-0"},
            timeout=90,
        )
        rng = r.headers.get("content-range", "")
        check("exact count on a filtered view", rng.endswith("/7449"), f"content-range={rng}")

        # -------------------------------------------------------------- rpcs
        print("\n[rpc] filter facets and the dial guard")
        r = requests.post(f"{URL}/rest/v1/rpc/filter_facets", headers=auth, json={}, timeout=90)
        facets = r.json() if r.status_code == 200 else {}
        check("filter_facets returns states", len(facets.get("states", [])) > 10,
              f"status={r.status_code} {str(facets)[:120]}")
        check("filter_facets returns top_gaps", len(facets.get("top_gaps", [])) >= 15,
              str(len(facets.get("top_gaps", []))))

        # a reportable business with a phone
        r = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,phone,name"
            f"&has_report=is.true&phone=not.is.null&limit=1",
            headers=auth, timeout=60,
        )
        target = r.json()[0]
        bid = target["business_id"]

        r = requests.post(
            f"{URL}/rest/v1/rpc/dial_precheck",
            headers=auth, json={"p_business_id": bid}, timeout=30,
        )
        pre = r.json()
        check("dial_precheck allows a clean lead", pre.get("allowed") is True, str(pre)[:200])
        check("dial_precheck returns the number itself",
              pre.get("phone") == target["phone"], str(pre)[:160])

        # ------------------------------------------------- the DNC promise
        print("\n[suppression] the REMOVE promise in every report footer")
        r = requests.post(
            f"{URL}/rest/v1/rpc/set_lead_status",
            headers=auth,
            json={"p_business_id": bid, "p_status": "dnc", "p_note": "smoke test"},
            timeout=30,
        )
        check("can mark a lead DNC", r.status_code in (200, 204), r.text[:160])

        r = requests.post(
            f"{URL}/rest/v1/rpc/dial_precheck",
            headers=auth, json={"p_business_id": bid}, timeout=30,
        )
        pre = r.json()
        check("dial_precheck now refuses the number",
              pre.get("allowed") is False and pre.get("reason") == "do_not_call",
              str(pre)[:200])

        r = requests.get(
            f"{URL}/rest/v1/do_not_call?select=phone&business_id=eq.{bid}",
            headers=auth, timeout=30,
        )
        check("number written to the do-not-call list", len(r.json()) == 1, r.text[:160])

        r = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id&business_id=eq.{bid}"
            f"&do_not_call=is.false",
            headers=auth, timeout=30,
        )
        check("suppressed lead drops out of the default list", r.json() == [], r.text[:160])

        # ------------------------------------------------ cooling off vs removal
        # These are two different things and the system must not conflate them.
        # A removal request is immediate and permanent. A soft no is parked.
        print("\n[cooling off] a soft no parks the lead, it does not burn it")
        soft = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,phone&has_report=is.true"
            f"&phone_kind=eq.mobile&do_not_call=is.false&snoozed=is.false&limit=1",
            headers=auth, timeout=60,
        ).json()[0]
        sid = soft["business_id"]

        # a call has to exist before it can have an outcome
        call = requests.post(
            f"{URL}/rest/v1/calls",
            headers={**auth, "Content-Type": "application/json",
                     "Prefer": "return=representation"},
            json={"business_id": sid, "to_number": soft["phone"],
                  "twilio_call_sid": f"SMOKE{secrets.token_hex(8)}",
                  "status": "completed"},
            timeout=30,
        ).json()[0]

        r = requests.post(
            f"{URL}/rest/v1/rpc/set_call_outcome",
            headers=auth,
            json={"p_call_id": call["id"], "p_outcome": "not_interested",
                  "p_notes": "smoke test soft no"},
            timeout=30,
        )
        out = r.json() if r.ok else {}
        check("soft no returns a cooling-off date",
              bool(out.get("snoozed_until")), f"{r.status_code} {r.text[:160]}")

        row = requests.get(
            f"{URL}/rest/v1/v_lead?select=status,snoozed,snoozed_until,do_not_call"
            f"&business_id=eq.{sid}",
            headers=auth, timeout=30,
        ).json()[0]
        check("lead is snoozed", row["snoozed"] is True, str(row)[:160])
        check("lead is NOT marked do-not-call", row["do_not_call"] is False, str(row)[:160])
        check("status reads not_interested", row["status"] == "not_interested", str(row))

        r = requests.get(
            f"{URL}/rest/v1/do_not_call?select=phone&business_id=eq.{sid}",
            headers=auth, timeout=30)
        check("a soft no does not touch the do-not-call list", r.json() == [], r.text[:120])

        # the phone stays open (operator judgement), WhatsApp does not
        pre = requests.post(f"{URL}/rest/v1/rpc/dial_precheck", headers=auth,
                            json={"p_business_id": sid}, timeout=30).json()
        check("calling a snoozed lead is allowed but warned",
              pre.get("allowed") is True
              and any("cooling off" in w.lower() for w in pre.get("warnings", [])),
              str(pre)[:220])

        wpre = requests.post(f"{URL}/rest/v1/rpc/whatsapp_precheck", headers=auth,
                             json={"p_business_id": sid}, timeout=30).json()
        check("WhatsApp to a snoozed lead is refused",
              wpre.get("allowed") is False and wpre.get("reason") == "cooling_off",
              str(wpre)[:220])

        # and it can be ended deliberately
        requests.post(f"{URL}/rest/v1/rpc/unsnooze_lead", headers=auth,
                      json={"p_business_id": sid, "p_note": "smoke test"}, timeout=30)
        row = requests.get(
            f"{URL}/rest/v1/v_lead?select=snoozed&business_id=eq.{sid}",
            headers=auth, timeout=30).json()[0]
        check("cooling off can be ended by hand", row["snoozed"] is False, str(row))

        for tbl in ("activities", "calls", "leads"):
            requests.delete(f"{URL}/rest/v1/{tbl}?business_id=eq.{sid}",
                            headers={**svc, "Prefer": "return=minimal"}, timeout=30)

        # ------------------------------------------------ inbound replies
        # The return path. A business that texts STOP back to the number that
        # called them must be suppressed, because every report promises it.
        print("\n[inbound] replies to the Twilio number")
        target = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,phone&has_report=is.true"
            f"&phone_kind=eq.mobile&do_not_call=is.false&limit=1&offset=5",
            headers=auth, timeout=60,
        ).json()[0]
        tid, tphone = target["business_id"], target["phone"]

        # an ordinary reply
        r = requests.post(
            f"{URL}/rest/v1/rpc/handle_inbound_message",
            headers=auth,
            json={"p_message_sid": f"SM{secrets.token_hex(8)}",
                  "p_from": tphone, "p_to": "+19124201502",
                  "p_body": "yes send me the details", "p_channel": "sms"},
            timeout=30,
        )
        res = r.json() if r.ok else {}
        check("reply is matched to the business",
              res.get("matched") is True and res.get("business_id") == tid,
              f"{r.status_code} {str(res)[:180]}")
        check("a normal reply is not treated as an opt-out",
              res.get("opted_out") is False, str(res)[:160])

        lead = requests.get(
            f"{URL}/rest/v1/v_lead?select=status,next_action_at,do_not_call"
            f"&business_id=eq.{tid}",
            headers=auth, timeout=30).json()[0]
        check("a reply raises a follow-up", bool(lead["next_action_at"]), str(lead)[:160])
        check("a reply does not suppress", lead["do_not_call"] is False, str(lead)[:160])

        # now an opt-out
        r = requests.post(
            f"{URL}/rest/v1/rpc/handle_inbound_message",
            headers=auth,
            json={"p_message_sid": f"SM{secrets.token_hex(8)}",
                  "p_from": tphone, "p_to": "+19124201502",
                  "p_body": "STOP", "p_channel": "sms"},
            timeout=30,
        )
        res = r.json() if r.ok else {}
        check("STOP is recognised", res.get("opted_out") is True, str(res)[:180])

        lead = requests.get(
            f"{URL}/rest/v1/v_lead?select=status,do_not_call&business_id=eq.{tid}",
            headers=auth, timeout=30).json()[0]
        check("STOP suppresses the lead",
              lead["do_not_call"] is True and lead["status"] == "dnc", str(lead)[:160])

        pre = requests.post(f"{URL}/rest/v1/rpc/dial_precheck", headers=auth,
                            json={"p_business_id": tid}, timeout=30).json()
        check("dialling is refused after STOP",
              pre.get("allowed") is False and pre.get("reason") == "do_not_call",
              str(pre)[:180])

        # "not interested" must NOT be read as a deletion request
        other = requests.get(
            f"{URL}/rest/v1/v_lead?select=business_id,phone&has_report=is.true"
            f"&phone_kind=eq.mobile&do_not_call=is.false&limit=1&offset=9",
            headers=auth, timeout=60).json()[0]
        r = requests.post(
            f"{URL}/rest/v1/rpc/handle_inbound_message",
            headers=auth,
            json={"p_message_sid": f"SM{secrets.token_hex(8)}",
                  "p_from": other["phone"], "p_to": "+19124201502",
                  "p_body": "not interested right now", "p_channel": "sms"},
            timeout=30,
        )
        check("'not interested' is a soft no, not a removal",
              r.ok and r.json().get("opted_out") is False, r.text[:180])

        # an unmatched number asking to be removed is still suppressed
        ghost = "+919000000001"
        r = requests.post(
            f"{URL}/rest/v1/rpc/handle_inbound_message",
            headers=auth,
            json={"p_message_sid": f"SM{secrets.token_hex(8)}",
                  "p_from": ghost, "p_to": "+19124201502",
                  "p_body": "remove me", "p_channel": "sms"},
            timeout=30,
        )
        res = r.json() if r.ok else {}
        check("unknown sender is still recorded",
              res.get("matched") is False and res.get("opted_out") is True,
              str(res)[:180])
        # '+' means a space in a query string, so an E.164 number has to be
        # percent-encoded or PostgREST looks for ' 919000000001'.
        ghost_q = quote(ghost, safe="")
        d = requests.get(f"{URL}/rest/v1/do_not_call?select=phone&phone=eq.{ghost_q}",
                         headers=auth, timeout=30).json()
        check("unknown sender's number is suppressed anyway", len(d) == 1, str(d)[:120])

        # Not `for bid in ...`: that would shadow the business_id the later
        # append-only checks still need, and they would then inspect a row this
        # loop had just deleted.
        for cleanup_id in (tid, other["business_id"]):
            for tbl in ("inbound_messages", "activities", "leads"):
                requests.delete(f"{URL}/rest/v1/{tbl}?business_id=eq.{cleanup_id}",
                                headers={**svc, "Prefer": "return=minimal"}, timeout=30)
            requests.delete(f"{URL}/rest/v1/do_not_call?business_id=eq.{cleanup_id}",
                            headers={**svc, "Prefer": "return=minimal"}, timeout=30)
        requests.delete(f"{URL}/rest/v1/do_not_call?phone=eq.{ghost_q}",
                        headers={**svc, "Prefer": "return=minimal"}, timeout=30)
        requests.delete(f"{URL}/rest/v1/inbound_messages?from_number=eq.{ghost_q}",
                        headers={**svc, "Prefer": "return=minimal"}, timeout=30)

        # ------------------------------------------------ append-only history
        print("\n[integrity] activities are append-only")
        r = requests.get(
            f"{URL}/rest/v1/activities?select=id&business_id=eq.{bid}",
            headers=auth, timeout=30,
        )
        acts = r.json()
        check("status change was logged", len(acts) >= 1, str(acts)[:160])
        if acts:
            aid = acts[0]["id"]
            r = requests.patch(
                f"{URL}/rest/v1/activities?id=eq.{aid}",
                headers={**auth, "Content-Type": "application/json"},
                json={"body": "tampered"},
                timeout=30,
            )
            # No UPDATE policy exists, so PostgREST matches no rows to change.
            r2 = requests.get(
                f"{URL}/rest/v1/activities?select=body&id=eq.{aid}",
                headers=auth, timeout=30,
            )
            unchanged = r2.json() and r2.json()[0]["body"] != "tampered"
            check("timeline cannot be edited", bool(unchanged),
                  f"patch={r.status_code} body={r2.text[:120]}")

            r = requests.delete(
                f"{URL}/rest/v1/activities?id=eq.{aid}", headers=auth, timeout=30
            )
            r2 = requests.get(
                f"{URL}/rest/v1/activities?select=id&id=eq.{aid}", headers=auth, timeout=30
            )
            check("timeline cannot be deleted", len(r2.json()) == 1,
                  f"delete={r.status_code}")

        # ------------------------------------------- imported tables read-only
        print("\n[integrity] imported tables are read-only to clients")
        r = requests.patch(
            f"{URL}/rest/v1/businesses?id=eq.{bid}",
            headers={**auth, "Content-Type": "application/json"},
            json={"name": "TAMPERED"},
            timeout=30,
        )
        r2 = requests.get(
            f"{URL}/rest/v1/businesses?select=name&id=eq.{bid}", headers=auth, timeout=30
        )
        check("businesses cannot be written by an agent",
              r2.json() and r2.json()[0]["name"] != "TAMPERED",
              f"patch={r.status_code}")

        # -------------------------------------------------------- storage
        print("\n[storage] report pages")
        r = requests.get(
            f"{URL}/rest/v1/reports?select=report_file,storage_path&limit=1",
            headers=auth, timeout=30,
        )
        rep = r.json()[0]
        r = requests.post(
            f"{URL}/storage/v1/object/sign/reports/{rep['storage_path']}",
            headers={**svc, "Content-Type": "application/json"},
            json={"expiresIn": 60},
            timeout=30,
        )
        check("report object exists in storage", r.status_code == 200, r.text[:160])
        if r.status_code == 200:
            signed = r.json()["signedURL"]
            rr = requests.get(f"{URL}/storage/v1{signed}", timeout=60)
            check("report HTML downloads",
                  rr.status_code == 200 and "<html" in rr.text.lower(),
                  f"status={rr.status_code} len={len(rr.text)}")

        r = requests.get(f"{URL}/storage/v1/object/public/reports/{rep['storage_path']}",
                         timeout=30)
        check("report is NOT publicly readable", r.status_code >= 400, f"status={r.status_code}")

        # ------------------------------------------------------------ cleanup
        print("\n[cleanup] undoing the test's side effects")
        requests.delete(f"{URL}/rest/v1/do_not_call?business_id=eq.{bid}",
                        headers={**svc, "Prefer": "return=minimal"}, timeout=30)
        requests.delete(f"{URL}/rest/v1/activities?business_id=eq.{bid}",
                        headers={**svc, "Prefer": "return=minimal"}, timeout=30)
        requests.delete(f"{URL}/rest/v1/leads?business_id=eq.{bid}",
                        headers={**svc, "Prefer": "return=minimal"}, timeout=30)
        r = requests.get(f"{URL}/rest/v1/leads?select=business_id&business_id=eq.{bid}",
                         headers=svc, timeout=30)
        check("test lead removed", r.json() == [], r.text[:120])

    finally:
        requests.delete(f"{URL}/auth/v1/admin/users/{user_id}", headers=svc, timeout=30)
        r = requests.get(f"{URL}/rest/v1/agents?select=id&id=eq.{user_id}",
                         headers=svc, timeout=30)
        check("throwaway agent deleted", r.json() == [], r.text[:120])

    print(f"\n  {passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
