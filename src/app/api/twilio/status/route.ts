import { createAdminClient } from "@/lib/supabase/admin";
import type { CallOutcome } from "@/lib/filters";
import { formBody, verifyTwilioRequest } from "@/lib/twilio";

/**
 * Twilio call status callback: initiated -> ringing -> answered -> completed.
 *
 * Uses the service-role client because Twilio arrives with no session. That is
 * exactly why the request is signature-verified first: without that check this
 * endpoint would be an unauthenticated write path into the calls table.
 */
export async function POST(req: Request) {
  const body = await formBody(req);

  const auth = verifyTwilioRequest(req, body);
  if (!auth.ok) {
    return new Response(`Rejected: ${auth.reason}`, { status: 403 });
  }

  const sid = body.CallSid;
  if (!sid) return new Response("", { status: 204 });

  const status = body.CallStatus ?? "unknown";
  const duration = Number(body.CallDuration ?? 0) || 0;

  const patch: Record<string, unknown> = {
    status,
    duration_seconds: duration,
    updated_at: new Date().toISOString(),
  };

  if (status === "in-progress") patch.answered_at = new Date().toISOString();
  if (["completed", "busy", "no-answer", "failed", "canceled"].includes(status)) {
    patch.ended_at = new Date().toISOString();
  }
  if (body.SipResponseCode) patch.error_code = body.SipResponseCode;
  if (body.ErrorCode) patch.error_code = body.ErrorCode;
  if (body.ErrorMessage) patch.error_message = body.ErrorMessage;

  const admin = createAdminClient();
  await admin.from("calls").update(patch).eq("twilio_call_sid", sid);

  // Twilio's own view of the call is not a disposition. A completed call may
  // still have reached nobody useful, so `outcome` is left for the agent and only
  // the unambiguous carrier-level failures are recorded automatically.
  const carrierOutcome: Record<string, CallOutcome> = {
    busy: "busy",
    "no-answer": "no_answer",
    failed: "failed",
  };
  const outcome = carrierOutcome[status];
  if (outcome) {
    const { data: row } = await admin
      .from("calls")
      .select("id, business_id, outcome")
      .eq("twilio_call_sid", sid)
      .maybeSingle();

    if (row && !row.outcome) {
      await admin.from("calls").update({ outcome }).eq("id", row.id);
      if (row.business_id) {
        await admin.from("activities").insert({
          business_id: row.business_id,
          kind: "call",
          channel: "call",
          direction: "out",
          outcome,
          body: `Twilio reported ${status}`,
          meta: { call_sid: sid, call_id: row.id, source: "twilio_status" },
        });
      }
    }
  }

  return new Response("", { status: 204 });
}
