"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  BANDS,
  CHANNELS,
  DEFAULT_FILTERS,
  LEAD_STATUSES,
  PHONE_KINDS,
  SORTS,
  activeFilterCount,
  filtersToQuery,
  type Filters,
  type SortKey,
} from "@/lib/filters";
import { nf, titleCase } from "@/lib/format";

type Facet = { value: string; count: number };

export function FilterPanel({
  filters,
  facets,
  matched,
  total,
}: {
  filters: Filters;
  facets: Record<string, Facet[]>;
  matched: number;
  total: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState<Filters>(filters);

  const active = activeFilterCount(f);

  /** Any filter change resets to page 1: staying on page 9 of a narrower result
   *  set is the classic way to land on an empty screen and think it's broken. */
  const commit = (next: Filters) => {
    setF(next);
    startTransition(() => {
      router.push(`/leads?${filtersToQuery({ ...next, page: 1 })}`, {
        scroll: false,
      });
    });
  };

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    commit({ ...f, [key]: value });

  const toggle = (key: keyof Filters, value: string) => {
    const cur = f[key] as string[];
    commit({
      ...f,
      [key]: cur.includes(value)
        ? cur.filter((v) => v !== value)
        : [...cur, value],
    });
  };

  return (
    <aside className="lg:sticky lg:top-[52px] lg:max-h-[calc(100vh-64px)] lg:self-start lg:overflow-y-auto">
      <div className="space-y-2.5 rounded-lg border border-line bg-panel p-3.5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            Filters {active > 0 && <span className="text-accent">({active})</span>}
          </h2>
          {active > 0 && (
            <button
              onClick={() => commit({ ...DEFAULT_FILTERS, sort: f.sort })}
              className="text-[11px] text-flag hover:underline"
            >
              Clear all
            </button>
          )}
        </div>

        <p className={`text-xs ${pending ? "text-faint" : "text-muted"}`}>
          <span className="num font-semibold">{nf(matched)}</span> match
          {pending && " · updating…"}
        </p>

        {/* ---- search ---- */}
        <SearchBox value={f.q} onCommit={(q) => commit({ ...f, q })} />

        {/* ---- the headline filter ---- */}
        <Group label="Report">
          <Segmented
            value={f.report}
            onChange={(v) => set("report", v as Filters["report"])}
            options={[
              { value: "", label: `All ${nf(total)}` },
              { value: "yes", label: "Has report" },
              { value: "no", label: "No report" },
            ]}
          />
        </Group>

        {/* ---- reachability: the thing that decides if a lead is workable ---- */}
        <Group label="Reachable by" hint="All selected channels must exist">
          <div className="flex flex-wrap gap-1">
            {CHANNELS.map((c) => (
              <Chip
                key={c.key}
                on={f.channels.includes(c.key)}
                onClick={() => toggle("channels", c.key)}
              >
                {c.label}
              </Chip>
            ))}
          </div>
        </Group>

        <Group label="Number type">
          <div className="flex flex-wrap gap-1">
            {PHONE_KINDS.map((k) => (
              <Chip
                key={k}
                on={f.phoneKinds.includes(k)}
                onClick={() => toggle("phoneKinds", k)}
              >
                {k}
              </Chip>
            ))}
          </div>
        </Group>

        {/* ---- site quality ---- */}
        <Group label="Site strength">
          <div className="flex flex-wrap gap-1">
            {BANDS.map((b) => (
              <Chip key={b} on={f.bands.includes(b)} onClick={() => toggle("bands", b)}>
                {b}
              </Chip>
            ))}
          </div>
          <Range
            label="Capability score"
            min={f.capMin}
            max={f.capMax}
            onMin={(v) => set("capMin", v)}
            onMax={(v) => set("capMax", v)}
          />
          <NumberInput
            label="Critical gaps, at least"
            value={f.gapsMin}
            onChange={(v) => set("gapsMin", v)}
          />
        </Group>

        {/* ---- pipeline ---- */}
        <Group label="Pipeline status">
          <div className="flex flex-wrap gap-1">
            {LEAD_STATUSES.map((s) => (
              <Chip
                key={s}
                on={f.statuses.includes(s)}
                onClick={() => toggle("statuses", s)}
              >
                {titleCase(s)}
              </Chip>
            ))}
          </div>
        </Group>

        {/* The review we sent, and whether it landed. */}
        <Group label="The review we sent">
          <LabelledSegmented
            label="Sent on WhatsApp"
            value={f.shared}
            onChange={(v) => set("shared", v as Filters["shared"])}
          />
          <LabelledSegmented
            label="They opened it"
            value={f.opened}
            onChange={(v) => set("opened", v as Filters["opened"])}
          />
          <Toggle
            label="Reachable on WhatsApp"
            on={f.waReachable}
            onChange={(v) => set("waReachable", v)}
          />
        </Group>

        <Group label="Effort">
          <Toggle
            label="Never called"
            on={f.neverCalled}
            onChange={(v) => set("neverCalled", v)}
          />
          <Toggle
            label="Follow-up due now"
            on={f.dueOnly}
            onChange={(v) => set("dueOnly", v)}
          />
          <NumberInput
            label="Attempts, at most"
            value={f.attemptsMax}
            onChange={(v) => set("attemptsMax", v)}
          />
          <NumberInput
            label="Dialling day"
            value={f.queueDay}
            onChange={(v) => set("queueDay", v)}
          />
        </Group>

        {/* ---- place and trade, from live facet counts ---- */}
        <FacetGroup
          label="State"
          options={facets.states ?? []}
          selected={f.states}
          onToggle={(v) => toggle("states", v)}
        />
        <FacetGroup
          label="City"
          options={facets.cities ?? []}
          selected={f.cities}
          onToggle={(v) => toggle("cities", v)}
          searchable
        />
        <FacetGroup
          label="Trade"
          options={facets.families ?? []}
          selected={f.families}
          onToggle={(v) => toggle("families", v)}
          pretty
        />
        <FacetGroup
          label="Category"
          options={facets.categories ?? []}
          selected={f.categories}
          onToggle={(v) => toggle("categories", v)}
          searchable
        />
        <FacetGroup
          label="Biggest gap on the report"
          options={facets.top_gaps ?? []}
          selected={f.topGaps}
          onToggle={(v) => toggle("topGaps", v)}
        />

        {/* ---- reputation ---- */}
        <Group label="Reputation">
          <NumberInput
            label="Reviews, at least"
            value={f.reviewsMin}
            onChange={(v) => set("reviewsMin", v)}
          />
          <NumberInput
            label="Rating, at least"
            value={f.ratingMin}
            step={0.1}
            onChange={(v) => set("ratingMin", v)}
          />
        </Group>

        {/* ---- quality of the prospect ---- */}
        <Group label="Prospect quality">
          <LabelledSegmented
            label="Has a website"
            value={f.website}
            onChange={(v) => set("website", v as Filters["website"])}
          />
          <LabelledSegmented
            label="Builder-hosted site"
            value={f.builder}
            onChange={(v) => set("builder", v as Filters["builder"])}
          />
          <NumberInput
            label="Businesses per domain, at most"
            hint="1 excludes every chain and franchise listing"
            value={f.chainMax}
            onChange={(v) => set("chainMax", v)}
          />
          <Toggle
            label="Include removed / DNC"
            on={f.includeDnc}
            onChange={(v) => set("includeDnc", v)}
          />
        </Group>

        {/* Soft nos are parked, not lost. Hidden by default so the working list
            stays clean; these two make them findable again. */}
        <Group
          label="Cooling off"
          hint="Businesses that said no recently are hidden until the period ends"
        >
          <Toggle
            label="Show them as well"
            on={f.includeSnoozed}
            onChange={(v) => set("includeSnoozed", v)}
          />
          <Toggle
            label="Only these"
            on={f.snoozedOnly}
            onChange={(v) => set("snoozedOnly", v)}
          />
        </Group>

        {/* ---- sort ---- */}
        <Group label="Sort">
          <select
            value={f.sort}
            onChange={(e) => set("sort", e.target.value as SortKey)}
            className="w-full rounded border border-line px-2 py-1.5 text-xs"
          >
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            value={f.perPage}
            onChange={(e) => set("perPage", Number(e.target.value))}
            className="w-full rounded border border-line px-2 py-1.5 text-xs"
          >
            {[25, 50, 100, 200].map((n) => (
              <option key={n} value={n}>
                {n} per page
              </option>
            ))}
          </select>
        </Group>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ pieces */

function SearchBox({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onCommit(local);
      }}
    >
      <label htmlFor="q" className="sr-only">
        Search by name, domain or phone
      </label>
      <input
        id="q"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        placeholder="Name, domain or phone…"
        className="w-full rounded border border-line px-2.5 py-1.5 text-xs"
      />
    </form>
  );
}

function Group({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="border-t border-line pt-2.5">
      <legend className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
        {label}
      </legend>
      {hint && <p className="mb-1.5 text-[10px] text-faint">{hint}</p>}
      <div className="space-y-1.5">{children}</div>
    </fieldset>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded border px-1.5 py-0.5 text-[11px] capitalize transition-colors ${
        on
          ? "border-accent bg-accent-wash font-semibold text-accent"
          : "border-line text-muted hover:border-accent"
      }`}
    >
      {children}
    </button>
  );
}

function Segmented({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex overflow-hidden rounded border border-line">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex-1 px-1.5 py-1 text-[11px] whitespace-nowrap transition-colors ${
            value === o.value
              ? "bg-accent font-semibold text-white"
              : "text-muted hover:bg-wash"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LabelledSegmented({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-[11px] text-muted">{label}</span>
      <Segmented
        value={value}
        onChange={onChange}
        options={[
          { value: "", label: "Any" },
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
      />
    </div>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 accent-[var(--color-accent)]"
      />
      {label}
    </label>
  );
}

function NumberInput({
  label,
  hint,
  value,
  step,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number | null;
  step?: number;
  onChange: (v: number | null) => void;
}) {
  const [local, setLocal] = useState(value === null ? "" : String(value));
  return (
    <div>
      <label className="mb-0.5 block text-[11px] text-muted">{label}</label>
      {hint && <p className="mb-1 text-[10px] text-faint">{hint}</p>}
      <input
        type="number"
        step={step}
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => onChange(local === "" ? null : Number(local))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onChange(local === "" ? null : Number(local));
          }
        }}
        className="w-full rounded border border-line px-2 py-1 text-xs"
      />
    </div>
  );
}

function Range({
  label,
  min,
  max,
  onMin,
  onMax,
}: {
  label: string;
  min: number | null;
  max: number | null;
  onMin: (v: number | null) => void;
  onMax: (v: number | null) => void;
}) {
  return (
    <div>
      <span className="mb-0.5 block text-[11px] text-muted">{label}</span>
      <div className="flex items-center gap-1.5">
        <NumberInput label="" value={min} onChange={onMin} />
        <span className="text-[10px] text-faint">to</span>
        <NumberInput label="" value={max} onChange={onMax} />
      </div>
    </div>
  );
}

/** A facet list with counts. Long lists get a filter box and are capped, because
 *  there are 300 cities and 100+ categories and no one scrolls that. */
function FacetGroup({
  label,
  options,
  selected,
  onToggle,
  searchable = false,
  pretty = false,
}: {
  label: string;
  options: Facet[];
  selected: string[];
  onToggle: (v: string) => void;
  searchable?: boolean;
  pretty?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [expanded, setExpanded] = useState(false);

  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    const hit = t ? options.filter((o) => o.value.toLowerCase().includes(t)) : options;
    // Always keep selected values visible, even if filtered out of the list.
    const sel = options.filter(
      (o) => selected.includes(o.value) && !hit.includes(o),
    );
    const list = [...sel, ...hit];
    return expanded || t ? list.slice(0, 200) : list.slice(0, 8);
  }, [options, term, expanded, selected]);

  if (!options.length) return null;

  return (
    <Group label={label}>
      {searchable && (
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder={`Filter ${label.toLowerCase()}…`}
          className="w-full rounded border border-line px-2 py-1 text-[11px]"
        />
      )}
      <ul className="space-y-0.5">
        {shown.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-baseline gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={selected.includes(o.value)}
                onChange={() => onToggle(o.value)}
                className="mt-0.5 h-3 w-3 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="min-w-0 flex-1 truncate text-muted" title={o.value}>
                {pretty ? titleCase(o.value) : o.value}
              </span>
              <span className="num shrink-0 text-[10px] text-faint">
                {nf(o.count)}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {options.length > 8 && !term && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[10px] text-accent hover:underline"
        >
          {expanded ? "Show fewer" : `Show all ${nf(options.length)}`}
        </button>
      )}
    </Group>
  );
}
