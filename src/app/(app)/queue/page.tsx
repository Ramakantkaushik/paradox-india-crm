import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Panel, Badge, Empty, Stat } from "@/components/ui";
import { WhatsAppButton } from "@/components/whatsapp-button";
import {
  nf,
  phoneDisplay,
  relative,
  titleCase,
  statusTone,
  bandTone,
} from "@/lib/format";

export const metadata = { title: "Call queue — Paradox" };
export const dynamic = "force-dynamic";

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  const { day: dayParam } = await searchParams;
  const supabase = await createClient();

  // Days come from the imported plan: 10 days of 40 calls.
  const { data: dayRows } = await supabase
    .from("call_queue")
    .select("day, done")
    .order("day");

  const days = [...new Set((dayRows ?? []).map((r) => r.day))];
  const openByDay = new Map<number, number>();
  for (const r of dayRows ?? []) {
    if (!r.done) openByDay.set(r.day, (openByDay.get(r.day) ?? 0) + 1);
  }

  // Default to the first day with anything left, so opening the page lands on
  // the work rather than on day 1 forever.
  const firstOpen = days.find((d) => (openByDay.get(d) ?? 0) > 0) ?? days[0] ?? 1;
  const day = dayParam ? Number(dayParam) : firstOpen;

  const { data: rows, error } = await supabase
    .from("v_lead")
    .select(
      `business_id, name, category, city, state, phone, phone_kind, capability_score,
       band, critical_gaps, top_gap, talking_point, status, attempts, last_called_at,
       queue_day, queue_done, do_not_call, phone_suppressed, has_report,
       whatsapp_reachable, report_opened`,
    )
    .eq("queue_day", day)
    .order("queue_position", { ascending: true });

  const list = rows ?? [];
  const remaining = list.filter((r) => !r.queue_done && !r.do_not_call).length;
  const totalOpen = [...openByDay.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={`Day ${day}`} value={nf(list.length)} sub="on the plan" />
        <Stat label="Left today" value={nf(remaining)} tone={remaining ? "text-accent" : "text-good"} />
        <Stat label="Open, all days" value={nf(totalOpen)} />
        <Stat label="Days planned" value={nf(days.length)} />
      </div>

      <Panel
        title="Dialling plan"
        action={
          <nav className="flex flex-wrap gap-1">
            {days.map((d) => {
              const open = openByDay.get(d) ?? 0;
              return (
                <Link
                  key={d}
                  href={`/queue?day=${d}`}
                  aria-current={d === day ? "page" : undefined}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    d === day
                      ? "border-accent bg-accent-wash font-semibold text-accent"
                      : open === 0
                        ? "border-line text-faint line-through"
                        : "border-line text-muted hover:border-accent"
                  }`}
                  title={open === 0 ? "Nothing left on this day" : `${open} left`}
                >
                  {d}
                </Link>
              );
            })}
          </nav>
        }
      >
        {error ? (
          <Empty title="Could not load the queue" hint={error.message} />
        ) : list.length === 0 ? (
          <Empty
            title="Nothing planned for this day"
            hint="The imported plan covers 10 days of 40 calls. Build your own list from the Leads page filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="thead-sticky">
                <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-3 py-2 text-right">#</th>
                  <th className="px-3 py-2">Business</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2 text-right">Site</th>
                  <th className="px-3 py-2">What to open with</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((r, i) => (
                  <tr
                    key={r.business_id}
                    className={`align-top hover:bg-wash ${
                      r.queue_done || r.do_not_call ? "opacity-45" : ""
                    }`}
                  >
                    <td className="num px-3 py-2 text-right text-xs text-faint">
                      {i + 1}
                    </td>
                    <td className="max-w-[24ch] px-3 py-2">
                      <Link
                        href={`/leads/${r.business_id}`}
                        className="block truncate font-medium hover:text-accent"
                        title={r.name ?? undefined}
                      >
                        {r.name || `#${r.business_id}`}
                      </Link>
                      <span className="block truncate text-[11px] text-faint">
                        {r.category} · {r.city}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="num text-xs whitespace-nowrap">
                        {phoneDisplay(r.phone)}
                      </span>
                      {r.phone_kind === "landline" && (
                        <span className="block text-[10px] text-warn">landline</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="num text-xs font-semibold">
                        {r.capability_score ?? "—"}
                      </span>
                      <span className="mt-0.5 block">
                        <Badge tone={bandTone(r.band)}>{r.band}</Badge>
                      </span>
                    </td>
                    <td className="max-w-[34ch] px-3 py-2">
                      <span className="text-xs">{r.talking_point ?? r.top_gap ?? "—"}</span>
                      {!!r.critical_gaps && (
                        <span className="mt-0.5 block text-[10px] text-flag">
                          {r.critical_gaps} critical gaps
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={statusTone(r.status)}>
                        {titleCase(r.status)}
                      </Badge>
                      {(r.attempts ?? 0) > 0 && (
                        <span className="mt-0.5 block text-[10px] text-faint">
                          {r.attempts} try · {relative(r.last_called_at)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {r.do_not_call || r.phone_suppressed ? (
                        <Badge tone="bg-flag-wash text-flag">DNC</Badge>
                      ) : (
                        <span className="flex items-center justify-end gap-1">
                          <Link
                            href={`/leads/${r.business_id}`}
                            className="rounded bg-accent px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                          >
                            Call
                          </Link>
                          <WhatsAppButton
                            businessId={r.business_id!}
                            reachable={Boolean(r.whatsapp_reachable)}
                            hasReport={Boolean(r.has_report)}
                            compact
                            label="WA"
                          />
                        </span>
                      )}
                      {r.report_opened && (
                        <span className="mt-0.5 block text-[10px] font-semibold text-good">
                          read it
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
