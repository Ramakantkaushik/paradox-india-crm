"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Opens WhatsApp with a personalised message and a link to the business's own
 * review already written out.
 *
 * It does not send. WhatsApp opens with the text pre-filled so it can be read,
 * edited and sent by hand — which is what was asked for, and also the behaviour
 * that keeps a business number alive. Every send is recorded against the lead
 * and mints an expiring share link, so "did they open it" is answerable later.
 */
export function WhatsAppButton({
  businessId,
  reachable,
  hasReport,
  blocked,
  snoozed,
  compact = false,
  label = "WhatsApp",
}: {
  businessId: number;
  reachable: boolean;
  hasReport: boolean;
  blocked?: boolean;
  snoozed?: boolean;
  compact?: boolean;
  label?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const why = blocked
    ? "This business asked to be removed"
    : snoozed
      ? "They said no recently — cooling off. End it from the lead page if you have a reason."
      : !hasReport
        ? "No report to send for this business"
        : !reachable
          ? "No WhatsApp number, and the phone on file is not a mobile"
          : null;

  async function go() {
    setBusy(true);
    setError(null);

    // Opened before the await, then pointed at the URL. A window.open() that
    // happens after an await is not tied to the click any more and browsers
    // block it as a popup.
    const tab = window.open("", "_blank");

    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ business_id: businessId }),
      });
      const data = await res.json();

      if (!res.ok) {
        tab?.close();
        setError(data.error ?? "Could not prepare the message");
        return;
      }

      if (tab) tab.location.href = data.wa_url;
      else window.location.href = data.wa_url;

      setSent(true);
      router.refresh();
    } catch {
      tab?.close();
      setError("Network error reaching the server");
    } finally {
      setBusy(false);
    }
  }

  if (why) {
    return (
      <span
        title={why}
        className={`inline-block cursor-not-allowed rounded border border-line text-faint ${
          compact ? "px-2 py-1 text-[11px]" : "px-3 py-2 text-xs"
        }`}
      >
        {label}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={go}
        disabled={busy}
        title="Open WhatsApp with a personalised message and a link to their review"
        className={`rounded font-semibold text-white hover:opacity-90 disabled:opacity-60 ${
          compact ? "px-2 py-1 text-[11px]" : "w-full px-3 py-2 text-xs"
        }`}
        style={{ background: "#128C7E" }}
      >
        {busy ? "Opening…" : sent ? "Open again" : label}
      </button>
      {error && (
        <span
          role="alert"
          className={`block text-[10px] text-flag ${compact ? "mt-0.5 max-w-[16ch]" : "mt-1"}`}
        >
          {error}
        </span>
      )}
    </>
  );
}
