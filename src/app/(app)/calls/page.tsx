import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Panel, Badge, Empty, Stat } from "@/components/ui";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/filters";
import { nf, dateTime, duration, phoneDisplay, titleCase } from "@/lib/format";

export const metadata = { title: "Call log — Paradox" };
export const dynamic = "force-dynamic";

const PER_PAGE = 60;

export default async function CallsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; outcome?: string }>;
}) {
  const { page: pageParam, outcome } = await searchParams;
  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const supabase = await createClient();

  let query = supabase
    .from("calls")
    .select(
      `id, business_id, to_number, mode, status, outcome, duration_seconds,
       recording_url, notes, started_at, answered_at, error_message,
       businesses ( name, city )`,
      { count: "exact" },
    )
    .order("started_at", { ascending: false })
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);

  // The value arrives from the URL, so it is narrowed against the enum rather
  // than trusted: an unknown ?outcome= should mean no filter, not a 500.
  if (outcome && (CALL_OUTCOMES as readonly string[]).includes(outcome)) {
    query = query.eq("outcome", outcome as CallOutcome);
  }

  const [callsRes, statsRes] = await Promise.all([
    query,
    supabase.from("v_dashboard_counts").select("calls_total, calls_today").single(),
  ]);

  const calls = callsRes.data ?? [];
  const count = callsRes.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PER_PAGE));
  const stats = statsRes.data ?? { calls_total: 0, calls_today: 0 };

  const connected = calls.filter((c) =>
    ["connected", "interested", "callback_requested", "gatekeeper"].includes(
      c.outcome ?? "",
    ),
  ).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Calls, all time" value={nf(stats.calls_total)} />
        <Stat label="Today" value={nf(stats.calls_today)} />
        <Stat
          label="Reached a person"
          value={nf(connected)}
          sub={`of ${nf(calls.length)} on this page`}
        />
        <Stat label="Matching filter" value={nf(count)} />
      </div>

      <Panel
        title="Call log"
        action={
          outcome ? (
            <Link href="/calls" className="text-xs text-accent">
              Clear filter ({titleCase(outcome)}) ×
            </Link>
          ) : undefined
        }
      >
        {callsRes.error ? (
          <Empty title="Could not load calls" hint={callsRes.error.message} />
        ) : calls.length === 0 ? (
          <Empty
            title="No calls yet"
            hint="Open the call queue and dial the first business on day 1."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="thead-sticky">
                <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Business</th>
                  <th className="px-3 py-2">Number</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2">Carrier</th>
                  <th className="px-3 py-2">Outcome</th>
                  <th className="px-3 py-2 text-right">Length</th>
                  <th className="px-3 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {calls.map((c) => {
                  const biz = c.businesses as { name?: string; city?: string } | null;
                  return (
                    <tr key={c.id} className="align-top hover:bg-wash">
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-muted">
                        {dateTime(c.started_at)}
                      </td>
                      <td className="max-w-[22ch] px-3 py-2">
                        {c.business_id ? (
                          <Link
                            href={`/leads/${c.business_id}`}
                            className="block truncate hover:text-accent"
                          >
                            {biz?.name || `#${c.business_id}`}
                          </Link>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                        <span className="block truncate text-[11px] text-faint">
                          {biz?.city ?? ""}
                        </span>
                      </td>
                      <td className="num px-3 py-2 text-xs whitespace-nowrap">
                        {phoneDisplay(c.to_number)}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-muted">
                        {c.mode === "agent_first" ? "me first" : c.mode}
                      </td>
                      <td className="px-3 py-2">
                        <Badge>{c.status}</Badge>
                        {c.error_message && (
                          <span className="mt-0.5 block max-w-[18ch] truncate text-[10px] text-flag">
                            {c.error_message}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {c.outcome ? (
                          <Link href={`/calls?outcome=${c.outcome}`}>
                            <Badge tone="bg-accent-wash text-accent">
                              {titleCase(c.outcome)}
                            </Badge>
                          </Link>
                        ) : (
                          <span
                            className="text-[10px] text-warn"
                            title="No disposition recorded — open the lead and set one"
                          >
                            not set
                          </span>
                        )}
                      </td>
                      <td className="num px-3 py-2 text-right text-xs whitespace-nowrap">
                        {duration(c.duration_seconds)}
                        {c.recording_url && (
                          <a
                            href={c.recording_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-0.5 block text-[10px] text-accent"
                          >
                            recording ↗
                          </a>
                        )}
                      </td>
                      <td className="max-w-[30ch] px-3 py-2 text-[11px] text-muted">
                        {c.notes ?? ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <nav className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs">
            <span className="text-faint">
              Page {page} of {nf(pages)}
            </span>
            <span className="flex gap-1.5">
              {page > 1 && (
                <Link
                  href={`/calls?page=${page - 1}${outcome ? `&outcome=${outcome}` : ""}`}
                  className="rounded border border-line px-2 py-1 hover:border-accent"
                >
                  Previous
                </Link>
              )}
              {page < pages && (
                <Link
                  href={`/calls?page=${page + 1}${outcome ? `&outcome=${outcome}` : ""}`}
                  className="rounded border border-line px-2 py-1 hover:border-accent"
                >
                  Next
                </Link>
              )}
            </span>
          </nav>
        )}
      </Panel>
    </div>
  );
}
