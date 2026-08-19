"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { logOutcome } from "@/app/(app)/leads/[id]/actions";
import {
  CALL_OUTCOMES,
  LEAD_STATUSES,
  type CallOutcome,
  type LeadStatus,
} from "@/lib/filters";
import { phoneDisplay, relative, titleCase } from "@/lib/format";
import { Panel } from "./ui";

type Mode = "agent_first" | "bridge";

export function CallPanel({
  businessId,
  name,
  phone,
  phoneKind,
  blocked,
  attempts,
  lastCalledAt,
  openCallId,
  status,
}: {
  businessId: number;
  name: string;
  phone: string | null;
  phoneKind: string;
  blocked: boolean;
  attempts: number;
  lastCalledAt: string | null;
  openCallId: number | null;
  status: string;
}) {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("agent_first");
  const [record, setRecord] = useState(false);
  const [dialing, setDialing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [callId, setCallId] = useState<number | null>(openCallId);
  const [placed, setPlaced] = useState(false);

  // "" is the unset state, which keeps the select controlled without needing a
  // sentinel value that could be mistaken for a real outcome.
  const [outcome, setOutcome] = useState<CallOutcome | "">("");
  const [notes, setNotes] = useState("");
  const [newStatus, setNewStatus] = useState<LeadStatus | "">("");
  const [followUpAt, setFollowUpAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function dial() {
    setDialing(true);
    setError(null);
    setWarnings([]);
    try {
      const res = await fetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ business_id: businessId, mode, record }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not start the call");
        return;
      }
      setCallId(data.call_id ?? null);
      setPlaced(true);
      setWarnings(data.warnings ?? []);
      if (data.log_error) {
        setError(`Call placed, but logging failed: ${data.log_error}`);
      }
      if (!data.callbacks) {
        setWarnings((w) => [
          ...w,
          "No public URL configured, so call status and recordings will not come back automatically. Set the outcome by hand below.",
        ]);
      }
      router.refresh();
    } catch {
      setError("Network error reaching the server");
    } finally {
      setDialing(false);
    }
  }

  async function save() {
    if (!callId || !outcome) return;
    setSaving(true);
    setError(null);
    const res = await logOutcome({
      callId,
      businessId,
      outcome,
      notes,
      status: newStatus || undefined,
      followUpAt: followUpAt || undefined,
      followUpNote: followUpAt ? "Callback agreed on the call" : undefined,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? "Could not save");
      return;
    }
    setSaved(true);
    setNotes("");
    setOutcome("");
    setFollowUpAt("");
    router.refresh();
  }

  if (blocked) {
    return (
      <Panel title="Call">
        <p className="p-4 text-xs text-flag">
          Calling is blocked for this business. It is on the do-not-call list.
        </p>
      </Panel>
    );
  }

  if (!phone) {
    return (
      <Panel title="Call">
        <p className="p-4 text-xs text-muted">
          No parseable phone number, so there is nothing to dial. Every other
          channel for this business is optional and may be absent too.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Call">
      <div className="space-y-3 p-4">
        <div>
          <a href={`tel:${phone}`} className="num text-lg font-semibold text-accent">
            {phoneDisplay(phone)}
          </a>
          <p className="mt-0.5 text-[11px] text-faint">
            {attempts > 0
              ? `${attempts} previous attempt${attempts > 1 ? "s" : ""} · last ${relative(lastCalledAt)}`
              : "Never called"}
            {phoneKind === "landline" && " · landline, likely a switchboard"}
          </p>
        </div>

        {/* ---- how to connect ---- */}
        <fieldset>
          <legend className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
            Connect
          </legend>
          <div className="flex overflow-hidden rounded border border-line">
            {(
              [
                ["agent_first", "Ring me first"],
                ["bridge", "Ring them first"],
              ] as [Mode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`flex-1 px-2 py-1.5 text-[11px] ${
                  mode === m
                    ? "bg-accent font-semibold text-white"
                    : "text-muted hover:bg-wash"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-faint">
            {mode === "agent_first"
              ? "Twilio rings your phone, then dials the business. You are already on the line when they pick up."
              : "Twilio rings the business first and connects them to you once they answer."}
          </p>
        </fieldset>

        <label className="flex items-center gap-2 text-[11px] text-muted">
          <input
            type="checkbox"
            checked={record}
            onChange={(e) => setRecord(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--color-accent)]"
          />
          Record this call
        </label>
        {record && (
          <p className="text-[10px] leading-relaxed text-warn">
            A recording of a business owner is personal data. Say at the start of
            the call that it is being recorded.
          </p>
        )}

        <button
          type="button"
          onClick={dial}
          disabled={dialing}
          className="w-full rounded bg-accent px-3 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {dialing ? "Connecting…" : placed ? "Call again" : `Call ${name.slice(0, 22)}`}
        </button>

        {error && (
          <p role="alert" className="rounded bg-flag-wash px-2.5 py-2 text-[11px] text-flag">
            {error}
          </p>
        )}
        {warnings.map((w) => (
          <p key={w} className="rounded bg-warn-wash px-2.5 py-2 text-[11px] text-warn">
            {w}
          </p>
        ))}

        {/* ---- disposition ----
            Twilio's status says whether the line connected, not whether the call
            was any use. That judgement is the agent's and is captured here. */}
        {callId && (
          <div className="space-y-2 border-t border-line pt-3">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
              How did it go?
            </span>

            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as CallOutcome | "")}
              className="w-full rounded border border-line px-2 py-1.5 text-xs"
              aria-label="Call outcome"
            >
              <option value="">Choose an outcome…</option>
              {CALL_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {titleCase(o)}
                </option>
              ))}
            </select>

            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="What they said…"
              className="w-full rounded border border-line px-2 py-1.5 text-xs"
              aria-label="Call notes"
            />

            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as LeadStatus | "")}
              className="w-full rounded border border-line px-2 py-1.5 text-xs"
              aria-label="Set pipeline status"
            >
              <option value="">
                Status: keep {titleCase(status)} (or derive from outcome)
              </option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {titleCase(s)}
                </option>
              ))}
            </select>

            <label className="block text-[11px] text-muted">
              Call back at (IST)
              <input
                type="datetime-local"
                value={followUpAt}
                onChange={(e) => setFollowUpAt(e.target.value)}
                className="mt-1 w-full rounded border border-line px-2 py-1.5 text-xs"
              />
            </label>

            <button
              type="button"
              onClick={save}
              disabled={!outcome || saving}
              className="w-full rounded border border-accent px-3 py-2 text-xs font-semibold text-accent hover:bg-accent-wash disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save outcome"}
            </button>
            {saved && <p className="text-[11px] text-good">Saved.</p>}
          </div>
        )}
      </div>
    </Panel>
  );
}
