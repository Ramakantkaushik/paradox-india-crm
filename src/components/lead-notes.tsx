"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addNote, setStatus, setTags } from "@/app/(app)/leads/[id]/actions";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/filters";
import { dateTime, titleCase } from "@/lib/format";
import { Panel } from "./ui";

/** Quick statuses, in the order a call actually tends to end. */
const QUICK: { status: LeadStatus; label: string; tone: string }[] = [
  { status: "interested", label: "Interested", tone: "border-good text-good hover:bg-good-wash" },
  { status: "callback", label: "Call back", tone: "border-warn text-warn hover:bg-warn-wash" },
  { status: "not_interested", label: "Not interested", tone: "border-line text-muted hover:bg-wash" },
  { status: "dnc", label: "Remove (DNC)", tone: "border-flag text-flag hover:bg-flag-wash" },
];

export function LeadNotes({
  businessId,
  status,
  tags,
  nextActionAt,
  nextAction,
}: {
  businessId: number;
  status: string;
  tags: string[];
  nextActionAt: string | null;
  nextAction: string | null;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [tagInput, setTagInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDnc, setConfirmDnc] = useState(false);

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) setError(res.error ?? "Failed");
    else router.refresh();
    return res.ok;
  }

  return (
    <Panel title="Update">
      <div className="space-y-3 p-4">
        {nextActionAt && (
          <p className="rounded bg-warn-wash px-2.5 py-2 text-[11px] text-warn">
            Follow up {dateTime(nextActionAt)}
            {nextAction ? ` — ${nextAction}` : ""}
          </p>
        )}

        {/* ---- quick status ---- */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map((q) => {
            const isDnc = q.status === "dnc";
            const armed = isDnc && confirmDnc;
            return (
              <button
                key={q.status}
                type="button"
                disabled={busy || status === q.status}
                onClick={async () => {
                  // Removal is irreversible from the operator's side: it writes
                  // the phone number to the do-not-call list and hides the
                  // business everywhere. Worth one extra click.
                  if (isDnc && !confirmDnc) {
                    setConfirmDnc(true);
                    return;
                  }
                  const ok = await run(() =>
                    setStatus(
                      businessId,
                      q.status,
                      isDnc ? "Asked to be removed" : undefined,
                    ),
                  );
                  if (ok) setConfirmDnc(false);
                }}
                className={`rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
                  armed ? "border-flag bg-flag text-white" : q.tone
                }`}
              >
                {armed ? "Confirm removal" : q.label}
              </button>
            );
          })}
        </div>

        <select
          value=""
          disabled={busy}
          onChange={(e) =>
            e.target.value &&
            run(() => setStatus(businessId, e.target.value as LeadStatus))
          }
          className="w-full rounded border border-line px-2 py-1.5 text-xs"
          aria-label="Set any status"
        >
          <option value="">Set another status…</option>
          {LEAD_STATUSES.filter((s) => s !== status).map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>

        {/* ---- note ---- */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!note.trim()) return;
            const ok = await run(() => addNote(businessId, note));
            if (ok) setNote("");
          }}
        >
          <label htmlFor="note" className="mb-1 block text-[11px] text-muted">
            Add a note
          </label>
          <textarea
            id="note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="w-full rounded border border-line px-2 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={busy || !note.trim()}
            className="mt-1.5 w-full rounded border border-line px-3 py-1.5 text-xs font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-50"
          >
            Save note
          </button>
        </form>

        {/* ---- tags ---- */}
        <div>
          <span className="mb-1 block text-[11px] text-muted">Tags</span>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                disabled={busy}
                onClick={() => run(() => setTags(businessId, tags.filter((x) => x !== t)))}
                title="Remove tag"
                className="rounded bg-wash px-1.5 py-0.5 text-[10px] text-muted hover:bg-flag-wash hover:text-flag"
              >
                {t} ×
              </button>
            ))}
            {tags.length === 0 && <span className="text-[10px] text-faint">none</span>}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const t = tagInput.trim().toLowerCase();
              if (!t || tags.includes(t)) return;
              const ok = await run(() => setTags(businessId, [...tags, t]));
              if (ok) setTagInput("");
            }}
          >
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Add a tag and press Enter"
              className="w-full rounded border border-line px-2 py-1 text-[11px]"
            />
          </form>
        </div>

        {error && (
          <p role="alert" className="rounded bg-flag-wash px-2.5 py-2 text-[11px] text-flag">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}
