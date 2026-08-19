import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Panel, Badge, Field, Empty } from "@/components/ui";
import { CallPanel } from "@/components/call-panel";
import { LeadNotes } from "@/components/lead-notes";
import { ReportViewer } from "@/components/report-viewer";
import { SnoozeNotice } from "@/components/snooze-notice";
import { WhatsAppButton } from "@/components/whatsapp-button";
import {
  nf,
  dateTime,
  relative,
  duration,
  phoneDisplay,
  titleCase,
  hostOf,
  statusTone,
  bandTone,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function LeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const businessId = Number(id);
  if (!Number.isInteger(businessId)) notFound();

  const supabase = await createClient();

  const { data: lead } = await supabase
    .from("v_lead")
    .select("*")
    .eq("business_id", businessId)
    .maybeSingle();

  if (!lead) notFound();

  const [activitiesRes, callsRes, webRes, profileRes, dealsRes] = await Promise.all([
    supabase
      .from("activities")
      .select("id, kind, channel, direction, outcome, body, at")
      .eq("business_id", businessId)
      .order("at", { ascending: false })
      .limit(60),
    supabase
      .from("calls")
      .select("id, twilio_call_sid, to_number, mode, status, outcome, duration_seconds, recording_url, notes, started_at")
      .eq("business_id", businessId)
      .order("started_at", { ascending: false })
      .limit(20),
    lead.domain
      ? supabase
          .from("web_facts")
          .select("emails, phones, whatsapp, title, description, pages, words, forms, has_schema, server, http_status, crawled_at")
          .eq("domain", lead.domain)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("profiles")
      .select("tagline, about, services, hours, keywords, logo")
      .eq("business_id", businessId)
      .maybeSingle(),
    supabase
      .from("deals")
      .select("id, stage, package, amount, currency, expected_close")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false }),
  ]);

  const activities = activitiesRes.data ?? [];
  const calls = callsRes.data ?? [];
  const web = webRes.data;
  const profile = profileRes.data;
  const deals = dealsRes.data ?? [];

  const talkingPoints = [lead.point_1, lead.point_2, lead.point_3].filter(Boolean);

  return (
    <div className="space-y-4">
      {/* ---- header ------------------------------------------------------- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/leads" className="text-xs text-accent hover:underline">
            ← Leads
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            {lead.name || `Business #${lead.business_id}`}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {[lead.category, lead.locality, lead.city, lead.state]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={statusTone(lead.status)}>{titleCase(lead.status)}</Badge>
          {lead.has_report && (
            <Badge tone={bandTone(lead.band)}>
              site {lead.capability_score}/100
            </Badge>
          )}
          {lead.do_not_call && <Badge tone="bg-flag-wash text-flag">Do not call</Badge>}
          {lead.queue_day && <Badge>Day {lead.queue_day}</Badge>}
          {(lead.chain_size ?? 1) > 20 && (
            <Badge
              tone="bg-warn-wash text-warn"
              title={`${lead.chain_size} businesses share ${lead.domain}`}
            >
              chain ×{lead.chain_size}
            </Badge>
          )}
        </div>
      </div>

      {lead.do_not_call && (
        <p className="rounded border border-flag/30 bg-flag-wash px-3 py-2 text-xs text-flag">
          This business asked to be removed. Calling is blocked and it is hidden
          from every list by default.
        </p>
      )}

      {!lead.do_not_call && lead.snoozed && lead.snoozed_until && (
        <SnoozeNotice
          businessId={businessId}
          until={lead.snoozed_until}
          reason={lead.snooze_reason}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px]">
        <div className="min-w-0 space-y-4">
          {/* ---- what to say --------------------------------------------- */}
          {(lead.opener || talkingPoints.length > 0 || lead.talking_point) && (
            <Panel title="What to say">
              <div className="space-y-3 p-4">
                {lead.opener && (
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      Opener
                    </span>
                    <p className="mt-0.5 text-sm font-medium">{lead.opener}</p>
                  </div>
                )}
                {lead.talking_point && lead.talking_point !== lead.opener && (
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                      Queue talking point
                    </span>
                    <p className="mt-0.5 text-sm">{lead.talking_point}</p>
                  </div>
                )}
                {talkingPoints.length > 0 && (
                  <ol className="space-y-1.5 border-t border-line pt-3">
                    {talkingPoints.map((p, i) => (
                      <li key={i} className="flex gap-2 text-xs leading-relaxed">
                        <span className="num shrink-0 text-faint">{i + 1}.</span>
                        <span>{p}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {lead.site_note && (
                  <p className="border-t border-line pt-3 text-[11px] text-faint">
                    Site attribution: {lead.site_note}
                  </p>
                )}
              </div>
            </Panel>
          )}

          {/* ---- the report --------------------------------------------- */}
          {lead.has_report ? (
            <Panel title="Review findings">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 p-4 sm:grid-cols-4">
                <Metric label="Capability" value={`${lead.capability_score}/100`} />
                <Metric
                  label="Critical gaps"
                  value={nf(lead.critical_gaps)}
                  tone={lead.critical_gaps ? "text-flag" : ""}
                />
                <Metric label="Total gaps" value={nf(lead.total_gaps)} />
                <Metric label="Already present" value={nf(lead.present)} />
                <Metric label="Pages read" value={nf(lead.pages_read)} />
                <Metric label="Findings" value={nf(lead.total_findings)} />
                <Metric label="Audit score" value={lead.audit_score ?? "—"} />
                <Metric label="Verdict" value={lead.site_verdict ?? "—"} />
              </div>
              {lead.top_gap && (
                <p className="border-t border-line px-4 py-2.5 text-xs">
                  <span className="text-faint">Biggest gap:</span>{" "}
                  <span className="font-medium">{lead.top_gap}</span>
                </p>
              )}
            </Panel>
          ) : null}

          {/* The report itself, open by default: it is the thing being talked
              about, so it should be on screen without a click. */}
          {lead.has_report && lead.report_file ? (
            <ReportViewer
              reportFile={lead.report_file}
              capabilityScore={lead.capability_score}
              criticalGaps={lead.critical_gaps}
              topGap={lead.top_gap}
            />
          ) : (
            <Panel title="Website review">
              <Empty
                title="No report was generated for this business"
                hint="It is in the dataset but outside the 7,449 that have a rendered review."
              />
            </Panel>
          )}

          {/* ---- technical findings ------------------------------------- */}
          {lead.audit_score !== null && (
            <Panel title="Audit findings">
              <div className="flex flex-wrap gap-1.5 p-4">
                {[
                  [lead.https === false, "No HTTPS"],
                  [lead.no_viewport === true, "Not mobile-ready"],
                  [lead.no_schema === true, "No structured data"],
                  [lead.no_h1 === true, "No headline"],
                  [
                    (lead.missing_security_headers ?? 0) > 0,
                    `${lead.missing_security_headers} security headers missing`,
                  ],
                ]
                  .filter(([bad]) => bad)
                  .map(([, label]) => (
                    <Badge key={label as string} tone="bg-flag-wash text-flag">
                      {label as string}
                    </Badge>
                  ))}
                {lead.audit_criticality && (
                  <Badge>{lead.audit_criticality}</Badge>
                )}
              </div>
              {web && (
                <dl className="border-t border-line px-4 py-2">
                  <Field label="Crawled">{dateTime(web.crawled_at)}</Field>
                  <Field label="Pages / words">
                    <span className="num">
                      {nf(web.pages)} / {nf(web.words)}
                    </span>
                  </Field>
                  <Field label="Enquiry forms">
                    {web.forms ? <span className="num">{web.forms}</span> : (
                      <span className="text-flag">none</span>
                    )}
                  </Field>
                  {web.server && <Field label="Server">{web.server}</Field>}
                  {!!web.emails?.length && (
                    <Field label="Emails on site">
                      <span className="break-all">{web.emails.join(", ")}</span>
                    </Field>
                  )}
                </dl>
              )}
            </Panel>
          )}

          {/* ---- timeline ----------------------------------------------- */}
          <Panel title={`Timeline · ${nf(activities.length)}`}>
            {activities.length === 0 ? (
              <Empty title="Nothing logged yet" hint="Calls and notes appear here." />
            ) : (
              <ol className="divide-y divide-line">
                {activities.map((a) => (
                  <li key={a.id} className="px-4 py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge>{titleCase(a.kind)}</Badge>
                        {a.outcome && (
                          <Badge tone="bg-accent-wash text-accent">
                            {titleCase(a.outcome)}
                          </Badge>
                        )}
                      </span>
                      <span
                        className="shrink-0 text-[10px] text-faint"
                        title={dateTime(a.at)}
                      >
                        {relative(a.at)}
                      </span>
                    </div>
                    {a.body && (
                      <p className="mt-1 text-xs whitespace-pre-wrap text-muted">
                        {a.body}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        {/* ---- right rail ----------------------------------------------- */}
        <div className="space-y-4">
          <CallPanel
            businessId={businessId}
            name={lead.name ?? `#${businessId}`}
            phone={lead.phone}
            phoneKind={lead.phone_kind ?? "none"}
            blocked={Boolean(lead.do_not_call || lead.phone_suppressed)}
            attempts={lead.attempts ?? 0}
            lastCalledAt={lead.last_called_at}
            openCallId={calls.find((c) => !c.outcome)?.id ?? null}
            status={lead.status ?? "new"}
          />

          <Panel title="Send the review">
            <div className="space-y-2 p-4">
              <WhatsAppButton
                businessId={businessId}
                reachable={Boolean(lead.whatsapp_reachable)}
                hasReport={Boolean(lead.has_report)}
                blocked={Boolean(lead.do_not_call || lead.phone_suppressed)}
                snoozed={Boolean(lead.snoozed)}
                label="Send on WhatsApp"
              />
              <p className="text-[11px] leading-relaxed text-faint">
                Opens WhatsApp with the message written out and a link to their
                review. Nothing is sent until you press send, so edit it first if
                you want to. Attach the page yourself as well if you prefer.
              </p>

              {lead.share_count ? (
                <div className="border-t border-line pt-2 text-[11px]">
                  <p className="text-muted">
                    Sent {lead.share_count}{" "}
                    {lead.share_count === 1 ? "time" : "times"} · last{" "}
                    {relative(lead.last_shared_at)}
                  </p>
                  {lead.report_opened ? (
                    <p className="mt-0.5 font-semibold text-good">
                      They opened it {relative(lead.report_viewed_at)} — worth a call.
                    </p>
                  ) : (
                    <p className="mt-0.5 text-faint">Not opened yet.</p>
                  )}
                </div>
              ) : null}
            </div>
          </Panel>

          <Panel title="Contact">
            <dl className="px-4 py-2">
              <Field label="Phone">
                {lead.phone ? (
                  <a href={`tel:${lead.phone}`} className="num text-accent">
                    {phoneDisplay(lead.phone)}
                  </a>
                ) : (
                  <span className="text-flag">none parseable</span>
                )}
              </Field>
              {lead.phone_kind !== "none" && (
                <Field label="Number type">{lead.phone_kind}</Field>
              )}
              {lead.whatsapp && (
                <Field label="WhatsApp">
                  <a
                    href={`https://wa.me/${lead.whatsapp.replace("+", "")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="num text-accent"
                  >
                    {phoneDisplay(lead.whatsapp)}
                  </a>
                </Field>
              )}
              {lead.email && (
                <Field label="Email">
                  <a href={`mailto:${lead.email}`} className="break-all text-accent">
                    {lead.email}
                  </a>
                  {lead.email_source === "web" && (
                    <span className="ml-1 text-[10px] text-faint">from site</span>
                  )}
                </Field>
              )}
              {lead.website && (
                <Field label="Website">
                  <a
                    href={lead.website}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent"
                  >
                    {hostOf(lead.website)} ↗
                  </a>
                </Field>
              )}
              {lead.maps_url && (
                <Field label="Maps">
                  <a
                    href={lead.maps_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent"
                  >
                    Open ↗
                  </a>
                </Field>
              )}
              {lead.instagram && (
                <Field label="Instagram">
                  <a href={lead.instagram} target="_blank" rel="noreferrer" className="text-accent">
                    Profile ↗
                  </a>
                </Field>
              )}
              {lead.linkedin && (
                <Field label="LinkedIn">
                  <a href={lead.linkedin} target="_blank" rel="noreferrer" className="text-accent">
                    Profile ↗
                  </a>
                </Field>
              )}
              {lead.address && <Field label="Address">{lead.address}</Field>}
              {lead.rating != null && (
                <Field label="Rating">
                  <span className="num">
                    {lead.rating}★ · {nf(lead.reviews)} reviews
                  </span>
                </Field>
              )}
            </dl>
          </Panel>

          <LeadNotes
            businessId={businessId}
            status={lead.status ?? "new"}
            tags={lead.tags ?? []}
            nextActionAt={lead.next_action_at}
            nextAction={lead.next_action}
          />

          {profile && (
            <Panel title="What their site says">
              <div className="space-y-2 p-4">
                {profile.tagline && (
                  <p className="text-sm font-medium">{profile.tagline}</p>
                )}
                {profile.about && (
                  <p className="text-xs leading-relaxed text-muted">
                    {profile.about.slice(0, 400)}
                  </p>
                )}
                {profile.hours && (
                  <p className="text-[11px] text-faint">Hours: {profile.hours}</p>
                )}
              </div>
            </Panel>
          )}

          {calls.length > 0 && (
            <Panel title={`Calls · ${calls.length}`}>
              <ul className="divide-y divide-line">
                {calls.map((c) => (
                  <li key={c.id} className="px-4 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="num text-xs">{c.to_number}</span>
                      <span className="text-[10px] text-faint">
                        {dateTime(c.started_at)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge>{c.status}</Badge>
                      {c.outcome && (
                        <Badge tone="bg-accent-wash text-accent">
                          {titleCase(c.outcome)}
                        </Badge>
                      )}
                      <span className="num text-[10px] text-faint">
                        {duration(c.duration_seconds)}
                      </span>
                      {c.recording_url && (
                        <a
                          href={c.recording_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] text-accent"
                        >
                          recording ↗
                        </a>
                      )}
                    </div>
                    {c.notes && (
                      <p className="mt-1 text-[11px] text-muted">{c.notes}</p>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {deals.length > 0 && (
            <Panel title="Deals">
              <ul className="divide-y divide-line">
                {deals.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-baseline justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <span>{d.package ?? "Untitled"}</span>
                    <span className="num">
                      {d.amount ? `₹${nf(d.amount)}` : "—"} · {d.stage}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Record">
            <dl className="px-4 py-2">
              <Field label="Business id">
                <span className="num">{lead.business_id}</span>
              </Field>
              <Field label="Source">{lead.source ?? "—"}</Field>
              <Field label="Trade">{titleCase(lead.family)}</Field>
              {lead.seed_tier && <Field label="Prior tier">{lead.seed_tier}</Field>}
              {lead.suggested_package && (
                <Field label="Suggested">{lead.suggested_package}</Field>
              )}
              {lead.report_file && (
                <Field label="Report file">
                  <span className="break-all text-[10px]">{lead.report_file}</span>
                </Field>
              )}
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone = "",
}: {
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
        {label}
      </div>
      <div className={`num mt-0.5 text-base font-semibold ${tone}`}>{value}</div>
    </div>
  );
}
