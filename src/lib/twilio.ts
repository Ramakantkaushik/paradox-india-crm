import twilio from "twilio";

export type CallMode = "agent_first" | "bridge" | "message";

/**
 * The shape dial_precheck() returns. Postgres functions returning jsonb are
 * typed as `Json` by the generator, which is honest but unusable, so the
 * contract is restated here next to the only code that consumes it.
 */
export type DialPrecheck =
  | { allowed: false; reason: string; detail?: string }
  | {
      allowed: true;
      phone: string;
      name: string | null;
      city: string | null;
      phone_kind: string;
      attempts: number;
      calls_today: number;
      daily_cap: number | null;
      warnings: string[];
    };

export function twilioConfig() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";
  const from = process.env.TWILIO_PHONE_NUMBER ?? "";
  const agent = process.env.MY_PHONE_NUMBER ?? "";
  const baseUrl = (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/$/, "");
  const webhookSecret = process.env.TWILIO_WEBHOOK_SECRET ?? "";

  const missing = [
    ["TWILIO_ACCOUNT_SID", accountSid],
    ["TWILIO_AUTH_TOKEN", authToken],
    ["TWILIO_PHONE_NUMBER", from],
    ["MY_PHONE_NUMBER", agent],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k as string);

  return { accountSid, authToken, from, agent, baseUrl, webhookSecret, missing };
}

export function twilioClient() {
  const { accountSid, authToken, missing } = twilioConfig();
  if (missing.length) {
    throw new Error(`Twilio is not configured: ${missing.join(", ")}`);
  }
  return twilio(accountSid, authToken);
}

/** E.164 check. Twilio rejects anything else, and it rejects it slowly. */
export function assertE164(n: string): string {
  const v = n.trim();
  if (!/^\+\d{10,15}$/.test(v)) {
    throw new Error(`Not a dialable E.164 number: ${n}`);
  }
  return v;
}

export function xml(body: string): Response {
  return new Response(body, {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

/**
 * Build inline TwiML for use when there is no public URL.
 *
 * On Vercel PUBLIC_BASE_URL is set and Twilio fetches TwiML over HTTP, which
 * also gives us status and recording callbacks. Locally there is usually no
 * tunnel, so the instructions are handed to Twilio inside the create() call
 * instead — outbound calling works either way, only the callbacks are lost.
 */
export function inlineTwiml(opts: {
  mode: CallMode;
  callerId: string;
  agentNumber: string;
  clientNumber: string;
  message?: string;
  record: boolean;
}): string {
  const { mode, callerId, agentNumber, clientNumber, message, record } = opts;
  const rec = record ? ' record="record-from-answer-dual"' : "";

  if (mode === "message") {
    return (
      `<?xml version="1.0" encoding="UTF-8"?><Response>` +
      `<Say voice="alice">${escapeXml(message || "Hello. Thank you for your time.")}</Say>` +
      `</Response>`
    );
  }

  // agent_first: Twilio rings us, then dials the business, so a human is already
  // on the line when they pick up. Nobody answers to silence.
  const dialTarget = mode === "agent_first" ? clientNumber : agentNumber;
  const greeting =
    mode === "agent_first"
      ? "Connecting you to the business now."
      : "Please hold while we connect you.";

  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Say voice="alice">${escapeXml(greeting)}</Say>` +
    `<Dial callerId="${escapeXml(callerId)}"${rec}>` +
    `<Number>${escapeXml(dialTarget)}</Number>` +
    `</Dial></Response>`
  );
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Webhook authentication.
 *
 * Twilio signs every request with the auth token, which is the real check. The
 * shared secret in the query string is a cheap second gate that also covers the
 * case where the signature cannot be validated because the deployment URL and
 * the URL Twilio signed differ (Vercel preview aliases do this).
 */
export function verifyTwilioRequest(
  req: Request,
  body: Record<string, string>,
): { ok: boolean; reason?: string } {
  const { authToken, webhookSecret } = twilioConfig();
  const url = new URL(req.url);

  if (webhookSecret) {
    if (url.searchParams.get("k") !== webhookSecret) {
      return { ok: false, reason: "bad shared secret" };
    }
  }

  const signature = req.headers.get("x-twilio-signature");
  if (!signature) {
    // With a shared secret configured, allow it through; otherwise refuse.
    return webhookSecret
      ? { ok: true }
      : { ok: false, reason: "no signature and no shared secret configured" };
  }

  const valid = twilio.validateRequest(authToken, signature, url.toString(), body);
  return valid ? { ok: true } : { ok: false, reason: "signature mismatch" };
}

export async function formBody(req: Request): Promise<Record<string, string>> {
  const text = await req.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  params.forEach((v, k) => (out[k] = v));
  return out;
}
