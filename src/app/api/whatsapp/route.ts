import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { publicOrigin } from "@/lib/public-url";
import { createClient } from "@/lib/supabase/server";

/**
 * Prepare a WhatsApp send.
 *
 * Returns a wa.me deep link with the message pre-filled. It does not send
 * anything: the operator reviews the text in WhatsApp and presses send, which is
 * both what was asked for and the right default — an unreviewed bulk send is how
 * a business number gets banned.
 *
 * The number is never taken from the request body. whatsapp_precheck() decides
 * who may be messaged and on which number, so the do-not-call list and the daily
 * cap cannot be bypassed by editing the payload.
 */
type Precheck = {
  allowed: boolean;
  reason?: string;
  detail?: string;
  number?: string;
  number_source?: string;
  name?: string;
  city?: string | null;
  domain?: string | null;
  top_gap?: string;
  score?: number | null;
  report_file?: string;
  template?: string;
  sender?: string;
  share_days?: number;
  sent_today?: number;
  daily_cap?: number | null;
};

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let body: { business_id?: number; message?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const businessId = Number(body.business_id);
  if (!Number.isInteger(businessId)) {
    return NextResponse.json({ error: "business_id is required" }, { status: 400 });
  }

  // Resolve the public address first. It is a configuration precondition rather
  // than anything to do with this business, so there is no point asking the
  // database who we may contact if no link we mint could be opened by anyone.
  const origin = publicOrigin(req.url);
  if (!origin.ok) {
    return NextResponse.json(
      { error: origin.detail, reason: origin.reason },
      { status: 503 },
    );
  }

  const { data: raw, error: checkError } = await supabase.rpc("whatsapp_precheck", {
    p_business_id: businessId,
  });

  if (checkError) {
    return NextResponse.json({ error: checkError.message }, { status: 500 });
  }

  const check = raw as unknown as Precheck | null;
  if (!check?.allowed) {
    return NextResponse.json(
      { error: check?.detail ?? check?.reason ?? "Cannot message this business",
        reason: check?.reason },
      { status: 409 },
    );
  }

  // 32 hex characters. Long enough that the share link cannot be guessed, and
  // short enough to sit in a WhatsApp message without wrapping oddly.
  const token = randomBytes(16).toString("hex");
  const link = `${origin.origin}/r/${token}`;

  const message =
    body.message?.trim() ||
    fillTemplate(check.template ?? "", {
      name: check.name ?? "there",
      city: check.city ?? "",
      domain: check.domain ?? "your website",
      top_gap: check.top_gap ?? "a few things worth fixing",
      score: check.score == null ? "" : String(check.score),
      link,
      sender: check.sender ?? "The Paradox",
    });

  const { error: regError } = await supabase.rpc("register_whatsapp", {
    p_business_id: businessId,
    p_token: token,
    p_number: check.number!,
    p_days: check.share_days ?? 14,
    p_body: `Sent the review on WhatsApp to ${check.number}`,
  });

  if (regError) {
    // The share row is what makes the link work, so a failure here means the
    // link would 404 for the business. Better to stop than to hand over a dead
    // link and record nothing.
    return NextResponse.json(
      { error: `Could not record the send: ${regError.message}` },
      { status: 500 },
    );
  }

  return NextResponse.json({
    wa_url: `https://wa.me/${check.number!.replace(/^\+/, "")}` +
      `?text=${encodeURIComponent(message)}`,
    number: check.number,
    number_source: check.number_source,
    message,
    link,
    share_days: check.share_days ?? 14,
    sent_today: (check.sent_today ?? 0) + 1,
    daily_cap: check.daily_cap ?? null,
  });
}

function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key) =>
    key in values ? values[key] : whole,
  );
}
