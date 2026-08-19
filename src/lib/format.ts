/** Display helpers. Indian conventions throughout: lakh grouping, IST, ₹. */

export const IST = "Asia/Kolkata";

export function nf(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("en-IN").format(n);
}

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
}

export function pct(
  part: number | null | undefined,
  whole: number | null | undefined,
): string {
  if (!whole || part === null || part === undefined) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

/** Twilio and Postgres both hand back UTC; the operator thinks in IST. */
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function dateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function relative(iso: string | null | undefined): string {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  const secs = Math.round((Date.now() - then) / 1000);
  const future = secs < 0;
  const s = Math.abs(secs);

  const units: [number, string][] = [
    [60, "sec"],
    [3600, "min"],
    [86400, "hr"],
    [2592000, "day"],
    [31536000, "mo"],
  ];
  let out = `${Math.round(s / 31536000)} yr`;
  for (let i = 0; i < units.length; i++) {
    if (s < units[i][0]) {
      const div = i === 0 ? 1 : units[i - 1][0];
      out = `${Math.max(1, Math.round(s / div))} ${units[i][1]}`;
      break;
    }
  }
  return future ? `in ${out}` : `${out} ago`;
}

export function duration(secs: number | null | undefined): string {
  if (!secs) return "—";
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

/** +919886747880 -> +91 98867 47880 */
export function phoneDisplay(e164: string | null | undefined): string {
  if (!e164) return "—";
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  if (m) return `+91 ${m[1]} ${m[2]}`;
  return e164;
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return "—";
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(
      /^www\./,
      "",
    );
  } catch {
    return url;
  }
}

export const STATUS_TONE: Record<string, string> = {
  new: "bg-wash text-muted",
  queued: "bg-accent-wash text-accent",
  attempted: "bg-wash text-muted",
  contacted: "bg-accent-wash text-accent",
  callback: "bg-warn-wash text-warn",
  interested: "bg-good-wash text-good",
  meeting_booked: "bg-good-wash text-good",
  proposal_sent: "bg-good-wash text-good",
  won: "bg-good-wash text-good",
  not_interested: "bg-flag-wash text-flag",
  lost: "bg-flag-wash text-flag",
  unreachable: "bg-wash text-faint",
  dnc: "bg-flag-wash text-flag",
};

export const BAND_TONE: Record<string, string> = {
  critical: "bg-flag-wash text-flag",
  weak: "bg-warn-wash text-warn",
  average: "bg-wash text-muted",
  strong: "bg-good-wash text-good",
  unknown: "bg-wash text-faint",
};

/* Every column from v_lead is nullable — a Postgres view cannot declare NOT
   NULL — so tone lookups take the null and fall back rather than indexing with
   it. A lead with no row in `leads` reads as 'new'. */
export function statusTone(s: string | null | undefined): string {
  return STATUS_TONE[s ?? "new"] ?? "bg-wash text-muted";
}

export function bandTone(b: string | null | undefined): string {
  return BAND_TONE[b ?? "unknown"] ?? "bg-wash text-faint";
}

export function titleCase(s: string | null | undefined): string {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
