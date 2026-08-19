import { createAdminClient } from "@/lib/supabase/admin";
import { escapeXml, formBody, verifyTwilioRequest, xml } from "@/lib/twilio";

/**
 * Inbound SMS (and WhatsApp, if a sender is ever provisioned) to the Twilio
 * number.
 *
 * This is the return path that was missing. The number that places the calls can
 * receive replies, and a business texting "STOP" back to it was being ignored —
 * while every report promises that word removes them. Now it suppresses the
 * number in the same transaction that records the message.
 *
 * Uses the service role because Twilio arrives with no session, which is exactly
 * why the request signature is verified first.
 *
 * Point Twilio at this URL under Phone Numbers → your number → Messaging →
 * "A message comes in".
 */
export async function POST(req: Request) {
  const body = await formBody(req);

  const auth = verifyTwilioRequest(req, body);
  if (!auth.ok) {
    return new Response(`Rejected: ${auth.reason}`, { status: 403 });
  }

  // WhatsApp addresses arrive prefixed: "whatsapp:+919886747880".
  const rawFrom = body.From ?? "";
  const isWhatsApp = rawFrom.startsWith("whatsapp:");
  const from = rawFrom.replace(/^whatsapp:/, "").trim();
  const to = (body.To ?? "").replace(/^whatsapp:/, "").trim();
  const text = (body.Body ?? "").trim();

  if (!from) return xml(emptyResponse());

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("handle_inbound_message", {
    p_message_sid: body.MessageSid ?? body.SmsMessageSid ?? `noSid-${Date.now()}`,
    p_from: from,
    p_to: to,
    p_body: text,
    p_channel: isWhatsApp ? "whatsapp" : "sms",
  });

  if (error) {
    // Return 200 regardless: a 500 makes Twilio retry, and a retry cannot fix a
    // logic error here. The message is already in Twilio's own logs.
    console.error("inbound handler failed", error.message);
    return xml(emptyResponse());
  }

  const result = data as { opted_out?: boolean; matched?: boolean } | null;

  // Confirm a removal in the same channel it was requested in. Silence after
  // someone asks to be removed reads as being ignored, and it is the one reply
  // worth spending a message on.
  if (result?.opted_out) {
    return xml(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Message>` +
        escapeXml(
          "Done — you have been removed and will not hear from us again. " +
            "Sorry for the interruption.",
        ) +
        `</Message></Response>`,
    );
  }

  // Anything else gets no auto-reply. A human is going to answer it, and an
  // automated "thanks for your message" would waste the opening.
  return xml(emptyResponse());
}

function emptyResponse(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
}
