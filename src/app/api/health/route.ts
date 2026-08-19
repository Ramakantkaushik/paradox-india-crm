import { NextResponse } from "next/server";
import { checkEnv } from "@/lib/env";
import { publicOrigin } from "@/lib/public-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { twilioConfig } from "@/lib/twilio";

/**
 * What is configured, and what still needs a database round trip to prove.
 *
 * Reachable without a session on purpose: if the app is misconfigured then
 * signing in is exactly what does not work, so an endpoint that requires signing
 * in to diagnose it would be useless.
 *
 * It reports only whether each value is present, never the value. The one thing
 * echoed back is the public origin, which is the deployment's own URL and is
 * already visible in the address bar.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const env = checkEnv();
  const twilio = twilioConfig();
  const origin = publicOrigin();

  const set = (v: string | undefined) => Boolean((v ?? "").trim());

  const config = {
    NEXT_PUBLIC_SUPABASE_URL: set(process.env.NEXT_PUBLIC_SUPABASE_URL),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: set(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    SUPABASE_SERVICE_ROLE_KEY: set(process.env.SUPABASE_SERVICE_ROLE_KEY),
    TWILIO_ACCOUNT_SID: set(process.env.TWILIO_ACCOUNT_SID),
    TWILIO_AUTH_TOKEN: set(process.env.TWILIO_AUTH_TOKEN),
    TWILIO_PHONE_NUMBER: set(process.env.TWILIO_PHONE_NUMBER),
    MY_PHONE_NUMBER: set(process.env.MY_PHONE_NUMBER),
    PUBLIC_BASE_URL: set(process.env.PUBLIC_BASE_URL),
    TWILIO_WEBHOOK_SECRET: set(process.env.TWILIO_WEBHOOK_SECRET),
  };

  // Reachability is a separate question from configuration: the keys can all be
  // present and still be wrong.
  type Probe = { ok: boolean; detail: string };
  const notTried: Probe = { ok: false, detail: "not attempted" };

  let database: Probe = notTried;
  if (env.ok) {
    try {
      const res = await fetch(
        `${env.supabaseUrl}/rest/v1/stats_snapshot?select=businesses_total&id=eq.1`,
        {
          headers: {
            apikey: env.supabaseAnonKey,
            Authorization: `Bearer ${env.supabaseAnonKey}`,
          },
          cache: "no-store",
        },
      );
      // An empty array is the correct, healthy answer: the anon key reaches
      // PostgREST and RLS refuses to hand over any rows. Both halves in one call.
      database = res.ok
        ? { ok: true, detail: "reachable, and RLS is refusing anonymous reads" }
        : {
            ok: false,
            detail:
              res.status === 401
                ? "PostgREST returned 401 — NEXT_PUBLIC_SUPABASE_ANON_KEY is wrong"
                : `PostgREST returned ${res.status}`,
          };
    } catch (e) {
      database = { ok: false, detail: e instanceof Error ? e.message : "unreachable" };
    }
  }

  /*
   * The service role is checked separately, and this exists because it had to be.
   * A deployment with a correct anon key and a broken service-role key looked
   * completely healthy here while three things were silently dead: the report
   * proxy, the public share link, and the recording of whether a business opened
   * their review. Every one of those runs as the service role.
   *
   * Two probes because the key is used for two different jobs: a privileged read
   * that RLS would otherwise block, and a Storage download.
   */
  let serviceRole: Probe = notTried;
  let storage: Probe = notTried;

  if (env.ok && set(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    try {
      const admin = createAdminClient();

      const { data, error } = await admin
        .from("reports")
        .select("report_file, storage_path")
        .limit(1);

      if (error) {
        serviceRole = {
          ok: false,
          detail: /jwt|api key|401/i.test(error.message)
            ? "rejected — SUPABASE_SERVICE_ROLE_KEY is wrong"
            : error.message,
        };
      } else {
        // A privileged read returning rows is the point: RLS blocks anon here.
        serviceRole = {
          ok: (data?.length ?? 0) > 0,
          detail:
            (data?.length ?? 0) > 0
              ? "privileged read succeeded"
              : "connected, but no report rows found — has the ETL been run?",
        };

        const path = data?.[0]?.storage_path;
        if (path) {
          const dl = await admin.storage.from("reports").download(path);
          storage = dl.error
            ? { ok: false, detail: `cannot read the reports bucket: ${dl.error.message}` }
            : { ok: true, detail: "report pages are readable" };
        }
      }
    } catch (e) {
      serviceRole = { ok: false, detail: e instanceof Error ? e.message : "failed" };
    }
  }

  /*
   * Twilio credentials are validated, not just counted.
   *
   * "All four variables are set" is not the same as "Twilio accepts them", and
   * the only other way to find out is to dial someone — which rings a real
   * business. Fetching the account resource is a free read that proves the SID
   * and auth token work together, and it also reports whether the account is
   * still a trial, which is the most common reason a call fails: trial accounts
   * can only reach numbers verified in the Twilio console.
   */
  let twilioAuth: Probe = notTried;
  let trial: boolean | null = null;

  if (twilio.missing.length === 0) {
    try {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilio.accountSid}.json`,
        {
          headers: {
            Authorization:
              "Basic " +
              Buffer.from(`${twilio.accountSid}:${twilio.authToken}`).toString("base64"),
          },
          cache: "no-store",
        },
      );
      if (res.status === 401) {
        twilioAuth = {
          ok: false,
          detail: "Twilio rejected the credentials — check TWILIO_AUTH_TOKEN",
        };
      } else if (!res.ok) {
        twilioAuth = { ok: false, detail: `Twilio returned ${res.status}` };
      } else {
        const acct = (await res.json()) as { status?: string; type?: string };
        trial = acct.type === "Trial";
        twilioAuth = {
          ok: acct.status === "active",
          detail:
            `credentials accepted; account ${acct.status ?? "unknown"}` +
            (trial ? ", Trial — can only call verified numbers" : ""),
        };
      }
    } catch (e) {
      twilioAuth = { ok: false, detail: e instanceof Error ? e.message : "unreachable" };
    }
  }

  const ready =
    env.ok &&
    database.ok &&
    serviceRole.ok &&
    storage.ok &&
    twilio.missing.length === 0 &&
    twilioAuth.ok &&
    origin.ok;

  return NextResponse.json(
    {
      ready,
      config,
      missing_required: env.missing,
      database,
      service_role: serviceRole,
      storage,
      calling: {
        ready: twilio.missing.length === 0 && twilioAuth.ok,
        missing: twilio.missing,
        credentials: twilioAuth,
        trial_account: trial,
      },
      sharing: origin.ok
        ? { ready: true, origin: origin.origin, source: origin.source }
        : { ready: false, reason: origin.reason, detail: origin.detail },
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      region: process.env.VERCEL_REGION ?? null,
    },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
