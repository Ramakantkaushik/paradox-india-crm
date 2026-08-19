import { createAdminClient } from "@/lib/supabase/admin";
import { formBody, verifyTwilioRequest } from "@/lib/twilio";

/**
 * Recording callback. Stores the SID and URL against the call.
 *
 * Only the reference is stored, not the audio. The recording stays on Twilio,
 * behind the account credentials, rather than being copied into a bucket where
 * it would need its own access rules. Note that a call recording of an Indian
 * business owner is personal data: recording is off by default and is a
 * per-call choice in the UI.
 */
export async function POST(req: Request) {
  const body = await formBody(req);

  const auth = verifyTwilioRequest(req, body);
  if (!auth.ok) {
    return new Response(`Rejected: ${auth.reason}`, { status: 403 });
  }

  const sid = body.CallSid;
  const recordingSid = body.RecordingSid;
  const recordingUrl = body.RecordingUrl;

  if (!sid || !recordingUrl) return new Response("", { status: 204 });

  const admin = createAdminClient();
  await admin
    .from("calls")
    .update({
      recording_sid: recordingSid ?? null,
      recording_url: `${recordingUrl}.mp3`,
      duration_seconds: Number(body.RecordingDuration ?? 0) || undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("twilio_call_sid", sid);

  return new Response("", { status: 204 });
}
