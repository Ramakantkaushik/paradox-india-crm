import Link from "next/link";
import type { ReactNode } from "react";

export function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border border-line bg-panel ${className}`}
    >
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
            {title}
          </h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  sub,
  href,
  tone = "",
}: {
  label: string;
  value: string;
  sub?: string;
  href?: string;
  tone?: string;
}) {
  const inner = (
    <>
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        {label}
      </div>
      <div className={`num mt-1.5 text-2xl leading-none font-semibold ${tone}`}>
        {value}
      </div>
      {sub && <div className="mt-1.5 text-xs text-faint">{sub}</div>}
    </>
  );

  const cls =
    "block rounded-lg border border-line bg-panel px-4 py-3.5 transition-colors";

  return href ? (
    <Link href={href} className={`${cls} hover:border-accent`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export function Badge({
  children,
  tone = "bg-wash text-muted",
  title,
}: {
  children: ReactNode;
  tone?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] whitespace-nowrap ${tone}`}
    >
      {children}
    </span>
  );
}

export function Empty({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) {
  return (
    <div className="px-4 py-14 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {hint && <p className="mx-auto mt-1.5 max-w-md text-xs text-faint">{hint}</p>}
    </div>
  );
}

/** A labelled key/value row, used down the left column of the lead detail. */
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2 last:border-0">
      <dt className="shrink-0 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-sm break-words">{children}</dd>
    </div>
  );
}

/** Horizontal proportion bar. Used for coverage, never for decoration. */
export function Bar({
  value,
  max,
  tone = "bg-accent",
}: {
  value: number | null | undefined;
  max: number | null | undefined;
  tone?: string;
}) {
  const v = value ?? 0;
  const m = max ?? 0;
  const w = m > 0 ? Math.min(100, (v / m) * 100) : 0;
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-line"
      role="img"
      aria-label={`${v} of ${m}`}
    >
      <div className={`h-full ${tone}`} style={{ width: `${w}%` }} />
    </div>
  );
}
