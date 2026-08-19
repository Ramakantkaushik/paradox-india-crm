import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { applyFilters, parseFilters, filtersToQuery, SORTS } from "@/lib/filters";
import { FilterPanel } from "@/components/filter-panel";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { Panel, Badge, Empty } from "@/components/ui";
import {
  nf,
  pct,
  phoneDisplay,
  relative,
  titleCase,
  hostOf,
  statusTone,
  bandTone,
} from "@/lib/format";

export const metadata = { title: "Leads — Paradox" };
export const dynamic = "force-dynamic";

const COLUMNS = `business_id, name, category, family, city, state, phone, phone_kind,
  whatsapp, email, website, domain, chain_size, rating, reviews, has_report,
  capability_score, band, critical_gaps, top_gap, site_verdict, audit_score,
  status, attempts, last_called_at, next_action_at, tags, do_not_call,
  queue_day, has_whatsapp, has_email, has_instagram, has_linkedin, is_builder_site,
  whatsapp_reachable, report_opened, report_viewed_at, share_count`;

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const supabase = await createClient();

  const from = (f.page - 1) * f.perPage;
  const to = from + f.perPage - 1;

  const [rowsRes, facetsRes, totalRes] = await Promise.all([
    applyFilters(
      supabase.from("v_lead").select(COLUMNS, { count: "exact" }),
      f,
    ).range(from, to),
    supabase.rpc("filter_facets"),
    // Unfiltered total, so the header can say "1,240 of 230,033" and the
    // operator can see how much of the dataset a filter set actually keeps.
    // Read from the snapshot rather than counted: a count(*) over 230,033 rows
    // cost 200 ms on every page load to produce a number that only changes
    // when the ETL runs.
    supabase.from("stats_snapshot").select("businesses_total").maybeSingle(),
  ]);

  const rows = rowsRes.data ?? [];
  const matched = rowsRes.count ?? 0;
  const total = totalRes.data?.businesses_total ?? 0;
  const facets = (facetsRes.data ?? {}) as Record<
    string,
    { value: string; count: number }[]
  >;
  const pages = Math.max(1, Math.ceil(matched / f.perPage));

  const pageHref = (p: number) =>
    `/leads?${filtersToQuery({ ...f, page: p })}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr] xl:grid-cols-[330px_1fr]">
      <FilterPanel filters={f} facets={facets} matched={matched} total={total} />

      <div className="min-w-0">
        <Panel
          title={`${nf(matched)} of ${nf(total)} businesses · ${pct(matched, total)}`}
          action={
            <div className="flex items-center gap-3">
              <span className="hidden text-[11px] text-faint sm:inline">
                {SORTS[f.sort].label}
              </span>
              <a
                href={`/api/leads/export?${filtersToQuery(f)}`}
                className="rounded border border-line px-2 py-1 text-[11px] text-muted hover:border-accent hover:text-accent"
              >
                Export CSV
              </a>
            </div>
          }
        >
          {rowsRes.error ? (
            <Empty title="Query failed" hint={rowsRes.error.message} />
          ) : rows.length === 0 ? (
            <Empty
              title="Nothing matches these filters"
              hint="Widen the filters, or clear them to see the whole dataset."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead className="thead-sticky">
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th className="px-3 py-2">Business</th>
                    <th className="px-3 py-2">Where</th>
                    <th className="px-3 py-2">Phone</th>
                    <th className="px-3 py-2 text-right">Site</th>
                    <th className="px-3 py-2">Biggest gap</th>
                    <th className="px-3 py-2 text-right">Reviews</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Reach</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => (
                    <tr key={r.business_id} className="align-top hover:bg-wash">
                      <td className="max-w-[22ch] px-3 py-2">
                        <Link
                          href={`/leads/${r.business_id}`}
                          className="block truncate font-medium hover:text-accent"
                          title={r.name ?? undefined}
                        >
                          {r.name || `#${r.business_id}`}
                        </Link>
                        <span className="block truncate text-[11px] text-faint">
                          {r.category ?? "—"}
                        </span>
                      </td>

                      <td className="max-w-[16ch] px-3 py-2">
                        <span className="block truncate text-xs">{r.city ?? "—"}</span>
                        <span className="block truncate text-[11px] text-faint">
                          {r.state ?? ""}
                        </span>
                      </td>

                      <td className="px-3 py-2">
                        {r.phone ? (
                          <>
                            <span className="num text-xs whitespace-nowrap">
                              {phoneDisplay(r.phone)}
                            </span>
                            {r.phone_kind === "landline" && (
                              <span
                                className="block text-[10px] text-warn"
                                title="Likely a switchboard rather than the owner"
                              >
                                landline
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-flag">no number</span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-right">
                        {r.has_report ? (
                          <>
                            <span className="num text-xs font-semibold">
                              {r.capability_score ?? "—"}
                            </span>
                            <span className="mt-0.5 block">
                              <Badge tone={bandTone(r.band)}>{r.band}</Badge>
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-faint">no report</span>
                        )}
                      </td>

                      <td className="max-w-[20ch] px-3 py-2">
                        <span className="block truncate text-xs" title={r.top_gap ?? undefined}>
                          {r.top_gap ?? "—"}
                        </span>
                        {!!r.critical_gaps && (
                          <span className="text-[10px] text-flag">
                            {r.critical_gaps} critical
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-right">
                        <span className="num text-xs">{nf(r.reviews)}</span>
                        {r.rating != null && (
                          <span className="num block text-[10px] text-faint">
                            {r.rating}★
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2">
                        <Badge tone={statusTone(r.status)}>
                          {titleCase(r.status)}
                        </Badge>
                        <span className="mt-0.5 block text-[10px] text-faint">
                          {r.attempts ? `${r.attempts} try` : ""}
                          {r.last_called_at ? ` · ${relative(r.last_called_at)}` : ""}
                        </span>
                      </td>

                      <td className="px-3 py-2">
                        <span className="flex gap-1 text-[10px] text-faint">
                          {r.has_whatsapp && <span title="WhatsApp">WA</span>}
                          {r.has_email && <span title="Email">@</span>}
                          {r.has_instagram && <span title="Instagram">IG</span>}
                          {r.has_linkedin && <span title="LinkedIn">LI</span>}
                        </span>
                        {r.domain && (
                          <span
                            className="mt-0.5 block max-w-[14ch] truncate text-[10px] text-faint"
                            title={r.domain}
                          >
                            {hostOf(r.domain)}
                          </span>
                        )}
                        {(r.chain_size ?? 1) > 20 && (
                          <span
                            className="text-[10px] text-warn"
                            title={`${r.chain_size} businesses share this domain — a franchise listing, not an owner who can commission a site`}
                          >
                            chain ×{r.chain_size}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {r.do_not_call ? (
                          <Badge tone="bg-flag-wash text-flag">DNC</Badge>
                        ) : (
                          <span className="flex items-center justify-end gap-1">
                            <Link
                              href={`/leads/${r.business_id}`}
                              className="rounded bg-accent px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                            >
                              Open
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
                          <span
                            className="mt-0.5 block text-[10px] font-semibold text-good"
                            title={`Opened their review ${relative(r.report_viewed_at)}`}
                          >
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

          {pages > 1 && (
            <nav
              aria-label="Pagination"
              className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-xs"
            >
              <span className="text-faint">
                Page {nf(f.page)} of {nf(pages)}
              </span>
              <span className="flex gap-1.5">
                {f.page > 1 && (
                  <Link
                    href={pageHref(f.page - 1)}
                    className="rounded border border-line px-2 py-1 hover:border-accent"
                  >
                    Previous
                  </Link>
                )}
                {f.page < pages && (
                  <Link
                    href={pageHref(f.page + 1)}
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
    </div>
  );
}
