/**
 * The filter contract shared by the URL, the sidebar and the query builder.
 *
 * Filters live in the URL so a view is linkable and the back button works.
 * Each filter is declared once here and applied once in applyFilters, so adding
 * one never means touching three files that can disagree.
 */
import type { PostgrestFilterBuilder } from "@supabase/postgrest-js";
import type { Database } from "@/lib/database.types";

type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];

export type LeadStatus = Enums<"lead_status">;
export type CallOutcome = Enums<"call_outcome">;
export type OutreachChannel = Enums<"outreach_channel">;
export type CapabilityBand = Enums<"capability_band">;
export type SiteVerdict = Enums<"site_verdict">;
export type PhoneKind = Enums<"phone_kind">;

export type SortKey =
  | "capability_asc"
  | "capability_desc"
  | "reviews_desc"
  | "rating_desc"
  | "critical_gaps_desc"
  | "audit_score_asc"
  | "attempts_asc"
  | "last_called_desc"
  | "next_action_asc"
  | "viewed_desc"
  | "name_asc";

export const SORTS: Record<SortKey, { label: string; column: string; asc: boolean }> = {
  capability_asc: { label: "Weakest site first", column: "capability_score", asc: true },
  capability_desc: { label: "Strongest site first", column: "capability_score", asc: false },
  critical_gaps_desc: { label: "Most critical gaps", column: "critical_gaps", asc: false },
  reviews_desc: { label: "Most reviewed", column: "reviews", asc: false },
  rating_desc: { label: "Highest rated", column: "rating", asc: false },
  audit_score_asc: { label: "Worst audit score", column: "audit_score", asc: true },
  attempts_asc: { label: "Fewest attempts", column: "attempts", asc: true },
  last_called_desc: { label: "Most recently called", column: "last_called_at", asc: false },
  next_action_asc: { label: "Next action due", column: "next_action_at", asc: true },
  // Someone who just read the review we sent them is the warmest call available.
  viewed_desc: { label: "Just read their review", column: "report_viewed_at", asc: false },
  name_asc: { label: "Name A–Z", column: "name", asc: true },
};

// Typed against the generated enums, so dropping or renaming a value in a
// migration fails the build here instead of producing a filter that silently
// matches nothing.
export const LEAD_STATUSES: readonly LeadStatus[] = [
  "new", "queued", "attempted", "contacted", "callback", "interested",
  "not_interested", "meeting_booked", "proposal_sent", "won", "lost",
  "unreachable", "dnc",
];

export const CALL_OUTCOMES: readonly CallOutcome[] = [
  "connected", "no_answer", "busy", "voicemail", "gatekeeper", "wrong_number",
  "invalid_number", "language_barrier", "callback_requested", "interested",
  "not_interested", "do_not_call", "failed",
];

export const BANDS: readonly CapabilityBand[] = [
  "critical", "weak", "average", "strong", "unknown",
];
export const VERDICTS: readonly SiteVerdict[] = ["OWN", "CHAIN", "PLATFORM"];
export const PHONE_KINDS: readonly PhoneKind[] = ["mobile", "landline", "none"];

export const CHANNELS = [
  { key: "phone", column: "has_phone", label: "Phone" },
  { key: "whatsapp", column: "has_whatsapp", label: "WhatsApp" },
  { key: "email", column: "has_email", label: "Email" },
  { key: "instagram", column: "has_instagram", label: "Instagram" },
  { key: "facebook", column: "has_facebook", label: "Facebook" },
  { key: "linkedin", column: "has_linkedin", label: "LinkedIn" },
  { key: "maps", column: "has_maps", label: "Maps" },
] as const;

export type Filters = {
  q: string;
  report: "" | "yes" | "no";
  states: string[];
  cities: string[];
  categories: string[];
  families: string[];
  bands: string[];
  topGaps: string[];
  verdicts: string[];
  statuses: string[];
  outcomes: string[];
  phoneKinds: string[];
  channels: string[];
  sources: string[];
  capMin: number | null;
  capMax: number | null;
  gapsMin: number | null;
  auditMin: number | null;
  auditMax: number | null;
  ratingMin: number | null;
  reviewsMin: number | null;
  attemptsMax: number | null;
  chainMax: number | null;
  website: "" | "yes" | "no";
  builder: "" | "yes" | "no";
  shared: "" | "yes" | "no";
  opened: "" | "yes" | "no";
  waReachable: boolean;
  neverCalled: boolean;
  dueOnly: boolean;
  includeDnc: boolean;
  // Sleeping leads are hidden by default. That is the point of a cooling-off
  // period: the operator should not have to remember who said no last week.
  includeSnoozed: boolean;
  snoozedOnly: boolean;
  queueDay: number | null;
  assigned: string;
  sort: SortKey;
  page: number;
  perPage: number;
};

export const DEFAULT_FILTERS: Filters = {
  q: "", report: "", states: [], cities: [], categories: [], families: [],
  bands: [], topGaps: [], verdicts: [], statuses: [], outcomes: [],
  phoneKinds: [], channels: [], sources: [],
  capMin: null, capMax: null, gapsMin: null, auditMin: null, auditMax: null,
  ratingMin: null, reviewsMin: null, attemptsMax: null, chainMax: null,
  website: "", builder: "", shared: "", opened: "", waReachable: false,
  neverCalled: false, dueOnly: false,
  includeDnc: false, includeSnoozed: false, snoozedOnly: false,
  queueDay: null, assigned: "",
  sort: "capability_asc", page: 1, perPage: 50,
};

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(p: Params, key: string): string | undefined {
  if (p instanceof URLSearchParams) return p.get(key) ?? undefined;
  const v = p[key];
  return Array.isArray(v) ? v[0] : v;
}

const list = (p: Params, key: string): string[] => {
  const raw = get(p, key);
  return raw ? raw.split(",").filter(Boolean) : [];
};

const num = (p: Params, key: string): number | null => {
  const raw = get(p, key);
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

const tri = (p: Params, key: string): "" | "yes" | "no" => {
  const raw = get(p, key);
  return raw === "yes" || raw === "no" ? raw : "";
};

export function parseFilters(p: Params): Filters {
  const sortRaw = get(p, "sort");
  const perPage = num(p, "perPage");
  return {
    q: (get(p, "q") ?? "").trim(),
    report: tri(p, "report"),
    states: list(p, "states"),
    cities: list(p, "cities"),
    categories: list(p, "categories"),
    families: list(p, "families"),
    bands: list(p, "bands"),
    topGaps: list(p, "topGaps"),
    verdicts: list(p, "verdicts"),
    statuses: list(p, "statuses"),
    outcomes: list(p, "outcomes"),
    phoneKinds: list(p, "phoneKinds"),
    channels: list(p, "channels"),
    sources: list(p, "sources"),
    capMin: num(p, "capMin"),
    capMax: num(p, "capMax"),
    gapsMin: num(p, "gapsMin"),
    auditMin: num(p, "auditMin"),
    auditMax: num(p, "auditMax"),
    ratingMin: num(p, "ratingMin"),
    reviewsMin: num(p, "reviewsMin"),
    attemptsMax: num(p, "attemptsMax"),
    chainMax: num(p, "chainMax"),
    website: tri(p, "website"),
    builder: tri(p, "builder"),
    shared: tri(p, "shared"),
    opened: tri(p, "opened"),
    waReachable: get(p, "waReachable") === "1",
    neverCalled: get(p, "neverCalled") === "1",
    dueOnly: get(p, "dueOnly") === "1",
    includeDnc: get(p, "includeDnc") === "1",
    includeSnoozed: get(p, "includeSnoozed") === "1",
    snoozedOnly: get(p, "snoozedOnly") === "1",
    queueDay: num(p, "queueDay"),
    assigned: get(p, "assigned") ?? "",
    sort: (sortRaw && sortRaw in SORTS ? sortRaw : "capability_asc") as SortKey,
    page: Math.max(1, num(p, "page") ?? 1),
    perPage: Math.min(200, Math.max(10, perPage ?? 50)),
  };
}

/** Serialise back to a query string, omitting anything left at its default. */
export function filtersToQuery(f: Filters): string {
  const p = new URLSearchParams();
  const put = (k: string, v: string | number | null | undefined) => {
    if (v !== null && v !== undefined && v !== "" && v !== 0) p.set(k, String(v));
  };
  const putList = (k: string, v: string[]) => {
    if (v.length) p.set(k, v.join(","));
  };

  put("q", f.q);
  put("report", f.report);
  putList("states", f.states);
  putList("cities", f.cities);
  putList("categories", f.categories);
  putList("families", f.families);
  putList("bands", f.bands);
  putList("topGaps", f.topGaps);
  putList("verdicts", f.verdicts);
  putList("statuses", f.statuses);
  putList("outcomes", f.outcomes);
  putList("phoneKinds", f.phoneKinds);
  putList("channels", f.channels);
  putList("sources", f.sources);
  put("capMin", f.capMin);
  put("capMax", f.capMax);
  put("gapsMin", f.gapsMin);
  put("auditMin", f.auditMin);
  put("auditMax", f.auditMax);
  put("ratingMin", f.ratingMin);
  put("reviewsMin", f.reviewsMin);
  put("attemptsMax", f.attemptsMax);
  put("chainMax", f.chainMax);
  put("website", f.website);
  put("builder", f.builder);
  put("shared", f.shared);
  put("opened", f.opened);
  if (f.waReachable) p.set("waReachable", "1");
  if (f.neverCalled) p.set("neverCalled", "1");
  if (f.dueOnly) p.set("dueOnly", "1");
  if (f.includeDnc) p.set("includeDnc", "1");
  if (f.includeSnoozed) p.set("includeSnoozed", "1");
  if (f.snoozedOnly) p.set("snoozedOnly", "1");
  put("queueDay", f.queueDay);
  put("assigned", f.assigned);
  if (f.sort !== "capability_asc") p.set("sort", f.sort);
  if (f.page > 1) p.set("page", String(f.page));
  if (f.perPage !== 50) p.set("perPage", String(f.perPage));
  return p.toString();
}

export function activeFilterCount(f: Filters): number {
  const d = DEFAULT_FILTERS;
  let n = 0;
  for (const k of Object.keys(d) as (keyof Filters)[]) {
    if (k === "sort" || k === "page" || k === "perPage") continue;
    const a = f[k];
    const b = d[k];
    if (Array.isArray(a)) {
      if (a.length) n++;
    } else if (a !== b) {
      n++;
    }
  }
  return n;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Q = PostgrestFilterBuilder<any, any, any, any, any>;

/**
 * Apply the filters to a query against v_lead.
 *
 * Note on DNC: suppressed businesses are excluded unless explicitly asked for.
 * Every report tells the recipient they can reply REMOVE and be deleted, so the
 * default list must not surface them and the operator has to opt in to see them.
 */
export function applyFilters<T extends Q>(query: T, f: Filters): T {
  let q = query;

  if (f.q) {
    const term = f.q.replace(/[%,()]/g, " ").trim();
    const digits = term.replace(/\D/g, "");
    const ors = [`name_norm.ilike.%${term.toLowerCase()}%`, `domain.ilike.%${term}%`];
    // A 6+ digit run is someone pasting a phone number, not typing a name.
    if (digits.length >= 6) ors.push(`phone.ilike.%${digits}%`);
    q = q.or(ors.join(",")) as T;
  }

  if (f.report === "yes") q = q.eq("has_report", true) as T;
  if (f.report === "no") q = q.eq("has_report", false) as T;

  if (f.states.length) q = q.in("state", f.states) as T;
  if (f.cities.length) q = q.in("city", f.cities) as T;
  if (f.categories.length) q = q.in("category", f.categories) as T;
  if (f.families.length) q = q.in("family", f.families) as T;
  if (f.bands.length) q = q.in("band", f.bands) as T;
  if (f.topGaps.length) q = q.in("top_gap", f.topGaps) as T;
  if (f.verdicts.length) q = q.in("site_verdict", f.verdicts) as T;
  if (f.statuses.length) q = q.in("status", f.statuses) as T;
  if (f.outcomes.length) q = q.in("last_outcome", f.outcomes) as T;
  if (f.phoneKinds.length) q = q.in("phone_kind", f.phoneKinds) as T;
  if (f.sources.length) q = q.in("source", f.sources) as T;

  // Channels are ANDed: asking for email and whatsapp means both, because the
  // point of the filter is "who can I reach this way".
  for (const key of f.channels) {
    const ch = CHANNELS.find((c) => c.key === key);
    if (ch) q = q.eq(ch.column, true) as T;
  }

  if (f.capMin !== null) q = q.gte("capability_score", f.capMin) as T;
  if (f.capMax !== null) q = q.lte("capability_score", f.capMax) as T;
  if (f.gapsMin !== null) q = q.gte("critical_gaps", f.gapsMin) as T;
  if (f.auditMin !== null) q = q.gte("audit_score", f.auditMin) as T;
  if (f.auditMax !== null) q = q.lte("audit_score", f.auditMax) as T;
  if (f.ratingMin !== null) q = q.gte("rating", f.ratingMin) as T;
  if (f.reviewsMin !== null) q = q.gte("reviews", f.reviewsMin) as T;
  if (f.attemptsMax !== null) q = q.lte("attempts", f.attemptsMax) as T;
  if (f.chainMax !== null) q = q.lte("chain_size", f.chainMax) as T;

  if (f.website === "yes") q = q.eq("has_website", true) as T;
  if (f.website === "no") q = q.eq("has_website", false) as T;
  if (f.builder === "yes") q = q.eq("is_builder_site", true) as T;
  if (f.builder === "no") q = q.eq("is_builder_site", false) as T;

  // "Sent them the review" and "they actually read it" are different questions,
  // and the second one is the reason to pick up the phone.
  if (f.shared === "yes") q = q.gt("share_count", 0) as T;
  if (f.shared === "no") q = q.eq("share_count", 0) as T;
  if (f.opened === "yes") q = q.eq("report_opened", true) as T;
  if (f.opened === "no") q = q.eq("report_opened", false) as T;
  if (f.waReachable) q = q.eq("whatsapp_reachable", true) as T;

  if (f.neverCalled) q = q.is("last_called_at", null) as T;
  if (f.dueOnly) q = q.lte("next_action_at", new Date().toISOString()) as T;
  if (f.queueDay !== null) q = q.eq("queue_day", f.queueDay) as T;
  if (f.assigned) q = q.eq("assigned_to", f.assigned) as T;

  if (!f.includeDnc) {
    q = q.eq("do_not_call", false) as T;
    q = q.eq("phone_suppressed", false) as T;
  }

  // Two different things, so two different filters. A removal request is
  // permanent; a cooling-off period expires by itself and the lead returns.
  if (f.snoozedOnly) {
    q = q.eq("snoozed", true) as T;
  } else if (!f.includeSnoozed) {
    q = q.eq("snoozed", false) as T;
  }

  const sort = SORTS[f.sort];
  q = q.order(sort.column, { ascending: sort.asc, nullsFirst: false }) as T;
  // Tie-break on the primary key so pagination is stable: without it, rows with
  // equal capability_score can reorder between pages and be shown twice.
  q = q.order("business_id", { ascending: true }) as T;

  return q;
}
