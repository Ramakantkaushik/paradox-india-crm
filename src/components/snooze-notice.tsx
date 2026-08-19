"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { unsnooze } from "@/app/(app)/leads/[id]/actions";
import { dateOnly, relative } from "@/lib/format";

/**
 * Shown when a lead is inside its cooling-off period after a soft no.
 *
 * Deliberately not a hard wall. The business did not ask to be removed — they
 * said "not now" — so the operator can end the period, and the override is
 * recorded on the timeline rather than being silent.
 */
export function SnoozeNotice({
  businessId,
  until,
  reason,
}: {
  businessId: number;
  until: string;
  reason: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="rounded border border-warn/30 bg-warn-wash px-3 py-2.5">
      <p className="text-xs font-semibold text-warn">
        Cooling off until {dateOnly(until)} ({relative(until)})
      </p>
      <p className="mt-0.5 text-[11px] leading-relaxed text-warn">
        They said no recently, so this lead is parked rather than dropped —
        WhatsApp is blocked and it is hidden from the working lists. It comes back
        on its own.
        {reason ? ` Noted at the time: “${reason}”` : ""}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await unsnooze(
            businessId,
            "Cooling-off ended early from the lead page",
          );
          setBusy(false);
          if (!res.ok) setError(res.error ?? "Failed");
          else router.refresh();
        }}
        className="mt-2 rounded border border-warn px-2 py-1 text-[11px] font-semibold text-warn hover:bg-white disabled:opacity-50"
      >
        {busy ? "Ending…" : "End it now"}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-[10px] text-flag">
          {error}
        </p>
      )}
    </div>
  );
}
