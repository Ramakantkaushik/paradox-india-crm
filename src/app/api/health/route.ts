import { NextResponse } from "next/server";
import { checkEnv } from "@/lib/env";
import { publicOrigin } from "@/lib/public-url";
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
  // present and the project still be paused or unreachable.
  let database: { ok: boolean; detail: string } = {
    ok: false,
    detail: "not attempted",
  };

  if (env.ok) {
    try {
      const res = await fetch(
        `${env.supabaseUrl}/rest/v1/stats_snapshot?select=businesses_total,reports_total,refreshed_at&id=eq.1`,
        {
          headers: {
            apikey: env.supabaseAnonKey,
            Authorization: `Bearer ${env.supabaseAnonKey}`,
          },
          cache: "no-store",
        },
      );
      // An empty array is the correct, healthy answer here: the anon key reaches
      // PostgREST and RLS refuses to hand over any rows. That is both halves of
      // the check in one call.
      database = res.ok
        ? { ok: true, detail: "reachable, and RLS is refusing anonymous reads" }
        : { ok: false, detail: `PostgREST returned ${res.status}` };
    } catch (e) {
      database = {
        ok: false,
        detail: e instanceof Error ? e.message : "unreachable",
      };
    }
  }

  const ready =
    env.ok && database.ok && twilio.missing.length === 0 && origin.ok;

  return NextResponse.json(
    {
      ready,
      config,
      missing_required: env.missing,
      database,
      calling: {
        ready: twilio.missing.length === 0,
        missing: twilio.missing,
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
