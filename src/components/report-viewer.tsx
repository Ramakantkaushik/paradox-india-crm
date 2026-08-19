"use client";

import { useState } from "react";
import { Panel } from "./ui";

/**
 * The report, embedded so it can be read during the call.
 *
 * Framed rather than re-implemented: this is the exact page the business
 * received, so what the operator reads and what the owner is looking at cannot
 * drift apart. The route serves it with a script-free CSP and
 * frame-ancestors 'self'.
 *
 * The iframe only mounts once open, so a lead page for a business with no
 * interest in the report never pays for the fetch.
 */
export function ReportViewer({
  reportFile,
  capabilityScore,
  criticalGaps,
  topGap,
  defaultOpen = true,
}: {
  reportFile: string;
  capabilityScore: number | null;
  criticalGaps: number | null;
  topGap: string | null;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [tall, setTall] = useState(false);
  const src = `/api/report/${encodeURIComponent(reportFile)}`;

  return (
    <Panel
      title="Their review — what they can see"
      action={
        <div className="flex items-center gap-2">
          {open && (
            <button
              type="button"
              onClick={() => setTall((v) => !v)}
              className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent hover:text-accent"
            >
              {tall ? "Shorter" : "Taller"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent hover:text-accent"
          >
            {open ? "Hide" : "Show"}
          </button>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent hover:text-accent"
          >
            New tab ↗
          </a>
        </div>
      }
    >
      {open ? (
        <div className="border-t border-line">
          <iframe
            src={src}
            title="Website review for this business"
            loading="lazy"
            className={`w-full bg-wash transition-[height] ${
              tall ? "h-[1400px]" : "h-[620px]"
            }`}
            // Nothing in these pages needs to script, navigate the top frame or
            // submit anything. sandbox with no allow-scripts enforces that even
            // if a future report template starts including JavaScript.
            sandbox=""
          />
          <p className="border-t border-line px-4 py-2 text-[11px] text-faint">
            Scroll inside the panel. This is the page the business received —
            quoting it directly is the point.
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 text-xs text-muted">
          <span>
            Score <span className="num font-semibold text-ink">{capabilityScore ?? "—"}</span>/100
          </span>
          <span>
            <span className="num font-semibold text-flag">{criticalGaps ?? 0}</span> critical gaps
          </span>
          {topGap && <span className="truncate">Biggest: {topGap}</span>}
        </div>
      )}
    </Panel>
  );
}
