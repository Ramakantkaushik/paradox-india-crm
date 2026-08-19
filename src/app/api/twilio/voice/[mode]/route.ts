import { escapeXml, twilioConfig, xml } from "@/lib/twilio";

/**
 * TwiML endpoint. Twilio fetches this when the call connects, so it only runs
 * when PUBLIC_BASE_URL is configured.
 *
 * Not signature-verified: Twilio signs with the request URL, and the shared
 * secret in the query string is what gates it. Nothing here reads or writes the
 * database, so the worst an unauthenticated hit can do is receive some XML.
 */
export async function POST(req: Request, ctx: { params: Promise<{ mode: string }> }) {
  return handle(req, ctx);
}

export async function GET(req: Request, ctx: { params: Promise<{ mode: string }> }) {
  return handle(req, ctx);
}

async function handle(
  req: Request,
  { params }: { params: Promise<{ mode: string }> },
) {
  const { mode } = await params;
  const url = new URL(req.url);
  const cfg = twilioConfig();

  if (cfg.webhookSecret && url.searchParams.get("k") !== cfg.webhookSecret) {
    return xml(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="rejected"/></Response>`,
    );
  }

  const client = url.searchParams.get("client") ?? "";
  const agent = url.searchParams.get("agent") ?? cfg.agent;
  const callerId = url.searchParams.get("callerId") ?? cfg.from;
  const record = url.searchParams.get("record") === "true";
  const message = url.searchParams.get("message") ?? "";
  const k = cfg.webhookSecret ? `?k=${encodeURIComponent(cfg.webhookSecret)}` : "";

  if (mode === "message") {
    return xml(
      `<?xml version="1.0" encoding="UTF-8"?><Response>` +
        `<Say voice="alice">${escapeXml(
          message || "Hello. This is a quick call from our team. Thank you for your time.",
        )}</Say></Response>`,
    );
  }

  const target = mode === "agent_first" ? client : agent;
  if (!target) {
    return xml(
      `<?xml version="1.0" encoding="UTF-8"?><Response>` +
        `<Say voice="alice">The call could not be connected because a number was missing.</Say>` +
        `</Response>`,
    );
  }

  const greeting =
    mode === "agent_first"
      ? "Connecting you to the business now."
      : "Please hold while we connect you.";

  const recordAttrs = record
    ? ` record="record-from-answer-dual"` +
      ` recordingStatusCallback="${escapeXml(cfg.baseUrl)}/api/twilio/recording${k}"` +
      ` recordingStatusCallbackMethod="POST"`
    : "";

  return xml(
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
      `<Say voice="alice">${escapeXml(greeting)}</Say>` +
      `<Dial callerId="${escapeXml(callerId)}" timeout="30"${recordAttrs}>` +
      `<Number>${escapeXml(target)}</Number>` +
      `</Dial></Response>`,
  );
}
