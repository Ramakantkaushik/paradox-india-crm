import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Panel, Stat, Bar, Badge, Empty } from "@/components/ui";
import { nf, pct, money, dateTime, titleCase, statusTone } from "@/lib/format";

export const metadata = { title: "Dashboard — Paradox" };
export const dynamic = "force-dynamic";

type Counts = {
  businesses_total: number;
  with_phone: number;
  with_mobile: number;
  with_email: number;
  with_whatsapp: number;
  with_website: number;
  reports_total: number;
  candidates_total: number;
  crawled_total: number;
  leads_touched: number;
  leads_won: number;
  leads_interested: number;
  leads_callback: number;
  dnc_total: number;
  calls_total: number;
  calls_today: number;
  queue_open: number;
  revenue_won: number;
};

export default async function DashboardPage() {
  const supabase = await createClient();

  const [
    countsRes,
    activityRes,
    facetsRes,
    recentRes,
    dueRes,
    openedRes,
    capRes,
    inboundRes,
  ] = await Promise.all([
      supabase.from("v_dashboard_counts").select("*").single(),
      supabase.rpc("call_activity", { p_days: 21 }),
      supabase.rpc("filter_facets"),
      supabase
        .from("calls")
        .select("id, business_id, to_number, status, outcome, duration_seconds, started_at")
        .order("started_at", { ascending: false })
        .limit(8),
      supabase
        .from("v_lead")
        .select("business_id, name, city, phone, next_action_at, next_action, status")
        .not("next_action_at", "is", null)
        .lte("next_action_at", new Date().toISOString())
        .order("next_action_at", { ascending: true })
        .limit(8),
      // Businesses that opened the review we sent them. The warmest call
      // available, and invisible unless something surfaces it.
      supabase
        .from("v_lead")
        .select("business_id, name, city, phone, report_viewed_at, capability_score, status")
        .eq("report_opened", true)
        .eq("do_not_call", false)
        .order("report_viewed_at", { ascending: false })
        .limit(8),
      supabase.from("app_settings").select("value").eq("key", "daily_call_cap").maybeSingle(),
      // Replies to the Twilio number. Someone choosing to answer is the best
      // thing that happens here, so it goes at the top of the screen.
      supabase
        .from("inbound_messages")
        .select("id, from_number, body, business_id, matched, opted_out, received_at")
        .eq("opted_out", false)
        .order("received_at", { ascending: false })
        .limit(6),
    ]);

  const c = (countsRes.data ?? {}) as Counts;
  const series = (activityRes.data ?? []) as {
    day: string;
    calls: number;
    connected: number;
    interested: number;
  }[];
  const facets = (facetsRes.data ?? {}) as Record<
    string,
    { value: string; count: number }[]
  >;
  const cap = Number(capRes.data?.value ?? 120);
  const peak = Math.max(1, ...series.map((s) => s.calls));

  if (countsRes.error) {
    return (
      <Panel title="Dashboard">
        <Empty
          title="Could not read the database"
          hint={countsRes.error.message}
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-5">
      {/* ---- what the dataset actually is ---------------------------------- */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Businesses"
          value={nf(c.businesses_total)}
          sub="whole India dataset"
          href="/leads"
        />
        <Stat
          label="With a report"
          value={nf(c.reports_total)}
          sub={`${pct(c.reports_total, c.businesses_total)} of all data`}
          href="/leads?report=yes"
        />
        <Stat
          label="Reachable by phone"
          value={nf(c.with_phone)}
          sub={`${nf(c.with_mobile)} mobile`}
          href="/leads?channels=phone"
        />
        <Stat
          label="Calls today"
          value={nf(c.calls_today)}
          sub={`cap ${nf(cap)}`}
          tone={c.calls_today >= cap ? "text-flag" : ""}
          href="/calls"
        />
        <Stat
          label="Queue open"
          value={nf(c.queue_open)}
          sub="dialling plan"
          href="/queue"
        />
        <Stat
          label="Won"
          value={nf(c.leads_won)}
          sub={money(c.revenue_won)}
          tone={c.leads_won ? "text-good" : ""}
          href="/leads?statuses=won"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* ---- channel reach --------------------------------------------- */}
        <Panel title="Channel reach">
          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-muted">
              Phone is the only channel that reaches the whole set. An
              email-first funnel would start by discarding{" "}
              {pct(c.businesses_total - c.with_email, c.businesses_total)} of the
              data.
            </p>
            {[
              { label: "Phone", n: c.with_phone, href: "/leads?channels=phone" },
              { label: "Website", n: c.with_website, href: "/leads?website=yes" },
              { label: "Email", n: c.with_email, href: "/leads?channels=email" },
              { label: "WhatsApp", n: c.with_whatsapp, href: "/leads?channels=whatsapp" },
            ].map((row) => (
              <Link key={row.label} href={row.href} className="block group">
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className="text-muted group-hover:text-accent">
                    {row.label}
                  </span>
                  <span className="num text-faint">
                    {nf(row.n)}{" "}
                    <span className="text-[10px]">
                      {pct(row.n, c.businesses_total)}
                    </span>
                  </span>
                </div>
                <Bar value={row.n} max={c.businesses_total} />
              </Link>
            ))}
          </div>
        </Panel>

        {/* ---- call activity --------------------------------------------- */}
        <Panel title="Calls, last 21 days" className="lg:col-span-2">
          {c.calls_total === 0 ? (
            <Empty
              title="No calls placed yet"
              hint="Open the call queue to start the first day of the dialling plan."
            />
          ) : (
            <div className="p-4">
              <div className="flex h-32 items-end gap-1" role="img"
                   aria-label="Daily call volume for the last 21 days">
                {series.map((s) => (
                  <div key={s.day} className="group relative flex-1">
                    <div
                      className="w-full rounded-t bg-line"
                      style={{ height: `${(s.calls / peak) * 100}%`, minHeight: s.calls ? 3 : 0 }}
                    >
                      <div
                        className="w-full rounded-t bg-accent"
                        style={{
                          height: s.calls ? `${(s.connected / s.calls) * 100}%` : 0,
                        }}
                      />
                    </div>
                    <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 rounded bg-ink px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white group-hover:block">
                      {s.day}: {s.calls} · {s.connected} reached
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-4 text-[10px] text-faint">
                <span className="flex items-center gap-1">
                  <i className="inline-block h-2 w-2 rounded-sm bg-accent" /> reached a person
                </span>
                <span className="flex items-center gap-1">
                  <i className="inline-block h-2 w-2 rounded-sm bg-line" /> dialled
                </span>
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* ---- somebody replied ----------------------------------------- */}
      {!!inboundRes.data?.length && (
        <Panel title="Replies to your number">
          <ul className="divide-y divide-line">
            {inboundRes.data.map((m) => (
              <li key={m.id} className="px-4 py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  {m.business_id ? (
                    <Link
                      href={`/leads/${m.business_id}`}
                      className="num text-sm font-medium hover:text-accent"
                    >
                      {m.from_number}
                    </Link>
                  ) : (
                    <span className="num text-sm">
                      {m.from_number}{" "}
                      <Badge tone="bg-warn-wash text-warn">unknown number</Badge>
                    </span>
                  )}
                  <span className="shrink-0 text-[10px] text-faint">
                    {dateTime(m.received_at)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs whitespace-pre-wrap text-muted">
                  {m.body}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* ---- they read it: call these first ---------------------------- */}
      {!!openedRes.data?.length && (
        <Panel
          title="They opened the review we sent"
          action={
            <Link href="/leads?opened=yes&sort=viewed_desc" className="text-xs text-accent">
              All →
            </Link>
          }
        >
          <ul className="divide-y divide-line">
            {openedRes.data.map((l) => (
              <li key={l.business_id}>
                <Link
                  href={`/leads/${l.business_id}`}
                  className="flex items-baseline justify-between gap-3 px-4 py-2.5 hover:bg-wash"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {l.name ?? `#${l.business_id}`}
                    </span>
                    <span className="text-xs text-faint">
                      {l.city} · site scores {l.capability_score ?? "—"}/100
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <Badge tone="bg-good-wash text-good">read it</Badge>
                    <span className="mt-0.5 block text-[10px] text-faint">
                      {dateTime(l.report_viewed_at)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* ---- follow-ups due ------------------------------------------- */}
        <Panel
          title="Follow-ups due"
          action={
            <Link href="/leads?dueOnly=1" className="text-xs text-accent">
              All →
            </Link>
          }
        >
          {!dueRes.data?.length ? (
            <Empty title="Nothing due" hint="Callbacks you agree on a call appear here." />
          ) : (
            <ul className="divide-y divide-line">
              {dueRes.data.map((l) => (
                <li key={l.business_id} className="px-4 py-2.5">
                  <Link
                    href={`/leads/${l.business_id}`}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {l.name ?? `#${l.business_id}`}
                      </span>
                      <span className="text-xs text-faint">
                        {l.city} · {l.next_action ?? "Follow up"}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <Badge tone={statusTone(l.status)}>
                        {titleCase(l.status)}
                      </Badge>
                      <span className="mt-0.5 block text-[10px] text-flag">
                        {dateTime(l.next_action_at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* ---- recent calls --------------------------------------------- */}
        <Panel
          title="Recent calls"
          action={
            <Link href="/calls" className="text-xs text-accent">
              All →
            </Link>
          }
        >
          {!recentRes.data?.length ? (
            <Empty title="No calls yet" />
          ) : (
            <ul className="divide-y divide-line">
              {recentRes.data.map((k) => (
                <li
                  key={k.id}
                  className="flex items-baseline justify-between gap-3 px-4 py-2.5"
                >
                  <span className="min-w-0">
                    <Link
                      href={`/leads/${k.business_id}`}
                      className="num block text-sm hover:text-accent"
                    >
                      {k.to_number}
                    </Link>
                    <span className="text-xs text-faint">{dateTime(k.started_at)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <Badge>{k.outcome ? titleCase(k.outcome) : k.status}</Badge>
                    <span className="num mt-0.5 block text-[10px] text-faint">
                      {k.duration_seconds}s
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ---- where the opportunity is --------------------------------- */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Biggest gap on the report">
          <ul className="divide-y divide-line">
            {(facets.top_gaps ?? []).slice(0, 8).map((g) => (
              <li key={g.value}>
                <Link
                  href={`/leads?report=yes&topGaps=${encodeURIComponent(g.value)}`}
                  className="flex items-baseline justify-between gap-3 px-4 py-2 hover:bg-wash"
                >
                  <span className="truncate text-xs">{g.value}</span>
                  <span className="num shrink-0 text-xs text-faint">{nf(g.count)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Trades">
          <ul className="divide-y divide-line">
            {(facets.families ?? []).slice(0, 8).map((f) => (
              <li key={f.value}>
                <Link
                  href={`/leads?families=${encodeURIComponent(f.value)}`}
                  className="flex items-baseline justify-between gap-3 px-4 py-2 hover:bg-wash"
                >
                  <span className="truncate text-xs">{titleCase(f.value)}</span>
                  <span className="num shrink-0 text-xs text-faint">{nf(f.count)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Pipeline">
          <div className="p-4">
            <dl className="space-y-2">
              {[
                ["Touched", c.leads_touched, "/leads?statuses=attempted,contacted"],
                ["Interested", c.leads_interested, "/leads?statuses=interested"],
                ["Callback agreed", c.leads_callback, "/leads?statuses=callback"],
                ["Removed on request", c.dnc_total, "/leads?includeDnc=1&statuses=dnc"],
              ].map(([label, n, href]) => (
                <Link
                  key={label as string}
                  href={href as string}
                  className="flex items-baseline justify-between gap-3 text-xs hover:text-accent"
                >
                  <dt className="text-muted">{label as string}</dt>
                  <dd className="num">{nf(n as number)}</dd>
                </Link>
              ))}
            </dl>
            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-faint">
              Every report says the recipient can reply REMOVE and be deleted.
              Suppressed businesses are hidden from all lists by default.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
