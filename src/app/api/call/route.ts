import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  assertE164,
  inlineTwiml,
  twilioClient,
  twilioConfig,
  type CallMode,
  type DialPrecheck,
} from "@/lib/twilio";

/**
 * Place a call to a business.
 *
 * The number is never taken from the request body. The client sends a
 * business_id and the server asks dial_precheck() for the number, which is what
 * enforces the do-not-call list, the daily cap and the calling window. A caller
 * who wants to dial a suppressed business cannot do it by editing the payload.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let body: { business_id?: number; mode?: CallMode; record?: boolean; message?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const businessId = Number(body.business_id);
  if (!Number.isInteger(businessId)) {
    return NextResponse.json({ error: "business_id is required" }, { status: 400 });
  }

  const mode: CallMode =
    body.mode === "bridge" || body.mode === "message" ? body.mode : "agent_first";
  const record = body.record === true;

  // ---- precheck -----------------------------------------------------------
  const { data: raw, error: checkError } = await supabase.rpc("dial_precheck", {
    p_business_id: businessId,
  });

  if (checkError) {
    return NextResponse.json({ error: checkError.message }, { status: 500 });
  }

  const check = raw as unknown as DialPrecheck | null;
  if (!check?.allowed) {
    return NextResponse.json(
      {
        error: check?.detail ?? check?.reason ?? "Not allowed",
        reason: check?.reason,
      },
      { status: 409 },
    );
  }

  const cfg = twilioConfig();
  if (cfg.missing.length) {
    return NextResponse.json(
      { error: `Twilio is not configured: ${cfg.missing.join(", ")}` },
      { status: 503 },
    );
  }

  let to: string;
  let clientNumber: string;
  try {
    clientNumber = assertE164(check.phone);
    // In agent_first the call Twilio places is to us, and the TwiML then dials
    // the business. In bridge and message it dials the business directly.
    to = mode === "agent_first" ? assertE164(cfg.agent) : clientNumber;
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Bad number" },
      { status: 422 },
    );
  }

  // ---- place the call -----------------------------------------------------
  const args: Record<string, unknown> = { to, from: cfg.from };
  const k = cfg.webhookSecret ? `&k=${encodeURIComponent(cfg.webhookSecret)}` : "";

  if (cfg.baseUrl) {
    const q =
      `?client=${encodeURIComponent(clientNumber)}` +
      `&agent=${encodeURIComponent(cfg.agent)}` +
      `&callerId=${encodeURIComponent(cfg.from)}` +
      `&record=${record}` +
      (body.message ? `&message=${encodeURIComponent(body.message)}` : "") +
      k;

    args.url = `${cfg.baseUrl}/api/twilio/voice/${mode}${q}`;
    args.statusCallback = `${cfg.baseUrl}/api/twilio/status?business_id=${businessId}${k}`;
    args.statusCallbackMethod = "POST";
    args.statusCallbackEvent = ["initiated", "ringing", "answered", "completed"];
  } else {
    // No public URL: hand Twilio the instructions directly. Outbound calling
    // still works, but there will be no status or recording callbacks.
    args.twiml = inlineTwiml({
      mode,
      callerId: cfg.from,
      agentNumber: cfg.agent,
      clientNumber,
      message: body.message,
      record,
    });
  }

  let sid: string;
  try {
    const call = await twilioClient().calls.create(args as never);
    sid = call.sid;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Twilio rejected the call";
    // Trial accounts can only reach verified numbers, which is the single most
    // common failure here and is worth naming rather than passing through raw.
    const hint = /unverified|not verified/i.test(msg)
      ? " Trial Twilio accounts can only call verified numbers."
      : "";
    return NextResponse.json({ error: msg + hint }, { status: 502 });
  }

  // ---- record it against the lead ----------------------------------------
  const { data: callId, error: regError } = await supabase.rpc("register_call", {
    p_business_id: businessId,
    p_call_sid: sid,
    p_to: to,
    p_from: cfg.from,
    p_agent_number: cfg.agent,
    p_mode: mode,
    p_record: record,
  });

  return NextResponse.json({
    call_sid: sid,
    call_id: callId ?? null,
    to,
    mode,
    warnings: check.warnings ?? [],
    calls_today: (check.calls_today ?? 0) + 1,
    daily_cap: check.daily_cap ?? null,
    callbacks: Boolean(cfg.baseUrl),
    // Surfaced rather than swallowed: the call is already ringing, so a failure
    // to log it must be visible instead of quietly losing the history.
    log_error: regError?.message ?? null,
  });
}
