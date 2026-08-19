import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Panel, Badge, Empty, Stat, Bar } from "@/components/ui";
import type { CapabilityBand } from "@/lib/filters";
import { nf, pct, titleCase, bandTone } from "@/lib/format";

export const metadata = { title: "Reports — Paradox" };
export const dynamic = "force-dynamic";

const PER_PAGE = 50;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; band?: string; gap?: string; q?: string }>;
}) {
  const { page: pageParam, band, gap, q } = await searchParams;
  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const supabase = await createClient();

  let query = supabase
    .from("v_lead")
    .select(
      `business_id, name, category, city, state, report_file, capability_score,
       band, critical_gaps, total_gaps, present, top_gap, phone, status`,
      { count: "exact" },
    )
    .eq("has_report", true)
    .order("capability_score", { ascending: true })
    .order("business_id", { ascending: true })
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);

  if (band) query = query.eq("band", band as CapabilityBand);
  if (gap) query = query.eq("top_gap", gap);
  if (q) query = query.ilike("name_norm", `%${q.toLowerCase()}%`);

  const [rowsRes, bandsRes, countsRes] = await Promise.all([
    query,
    supabase.from("reports").select("band"),
    supabase.from("v_dashboard_counts").select("reports_total, businesses_total").single(),
  ]);

  const rows = rowsRes.data ?? [];
  const count = rowsRes.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PER_PAGE));
  const totals = countsRes.data ?? { reports_total: 0, businesses_total: 0 };

  const bandCounts = new Map<string, number>();
  for (const r of bandsRes.data ?? []) {
    const b = r.band ?? "unknown";
    bandCounts.set(b, (bandCounts.get(b) ?? 0) + 1);
  }
  const weak = (bandCounts.get("critical") ?? 0) + (bandCounts.get("weak") ?? 0);
  const reportsTotal = totals.reports_total ?? 0;

  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { band, gap, q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/reports?${p.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Reports generated"
          value={nf(reportsTotal)}
          sub={`${pct(reportsTotal, totals.businesses_total)} of the dataset`}
        />
        <Stat
          label="Weak or critical"
          value={nf(weak)}
          sub="the strongest case to make"
          tone="text-flag"
          href="/reports?band=critical"
        />
        <Stat label="Matching filter" value={nf(count)} />
        <Stat
          label="Average or strong"
          value={nf(reportsTotal - weak)}
          sub="harder sell, site already works"
        />
      </div>

      <Panel title="Site strength across the reportable set">
        <div className="space-y-2 p-4">
          {["critical", "weak", "average", "strong", "unknown"].map((b) => {
            const n = bandCounts.get(b) ?? 0;
            if (!n) return null;
            return (
              <Link key={b} href={link({ band: band === b ? undefined : b })} className="block">
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className={band === b ? "font-semibold text-accent" : "text-muted"}>
                    {titleCase(b)}
                  </span>
                  <span className="num text-faint">
                    {nf(n)} <span className="text-[10px]">{pct(n, reportsTotal)}</span>
                  </span>
                </div>
                <Bar
                  value={n}
                  max={reportsTotal}
                  tone={b === "critical" || b === "weak" ? "bg-flag" : "bg-accent"}
                />
              </Link>
            );
          })}
          <p className="pt-1 text-[11px] leading-relaxed text-faint">
            Most reportable sites score average or better. The commercial case is
            strongest at the weak end, which is why the list is sorted worst-first.
          </p>
        </div>
      </Panel>

      <Panel
        title="Every report"
        action={
          band || gap || q ? (
            <Link href="/reports" className="text-xs text-accent">
              Clear filters ×
            </Link>
          ) : undefined
        }
      >
        {rowsRes.error ? (
          <Empty title="Could not load reports" hint={rowsRes.error.message} />
        ) : rows.length === 0 ? (
          <Empty title="No reports match" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="thead-sticky">
                <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-3 py-2">Business</th>
                  <th className="px-3 py-2">Where</th>
                  <th className="px-3 py-2 text-right">Score</th>
                  <th className="px-3 py-2 text-right">Gaps</th>
                  <th className="px-3 py-2">Biggest gap</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.business_id} className="hover:bg-wash">
                    <td className="max-w-[28ch] px-3 py-2">
                      <Link
                        href={`/leads/${r.business_id}`}
                        className="block truncate font-medium hover:text-accent"
                      >
                        {r.name || `#${r.business_id}`}
                      </Link>
                      <span className="block truncate text-[11px] text-faint">
                        {r.category}
                      </span>
                    </td>
                    <td className="max-w-[16ch] truncate px-3 py-2 text-xs">
                      {r.city}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="num text-xs font-semibold">
                        {r.capability_score}
                      </span>
                      <span className="mt-0.5 block">
                        <Badge tone={bandTone(r.band)}>{r.band}</Badge>
                      </span>
                    </td>
                    <td className="num px-3 py-2 text-right text-xs">
                      <span className={r.critical_gaps ? "text-flag" : ""}>
                        {r.critical_gaps}
                      </span>
                      <span className="text-faint"> / {r.total_gaps}</span>
                    </td>
                    <td className="max-w-[26ch] px-3 py-2">
                      <Link
                        href={link({ gap: gap === r.top_gap ? undefined : r.top_gap ?? undefined })}
                        className="block truncate text-xs hover:text-accent"
                        title={r.top_gap ?? undefined}
                      >
                        {r.top_gap ?? "—"}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <a
                        href={`/api/report/${encodeURIComponent(r.report_file ?? "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent hover:text-accent"
                      >
                        View ↗
                      </a>
                    </td>
                  </tr>
                ))}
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
                  href={link({ page: String(page - 1) })}
                  className="rounded border border-line px-2 py-1 hover:border-accent"
                >
                  Previous
                </Link>
              )}
              {page < pages && (
                <Link
                  href={link({ page: String(page + 1) })}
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
