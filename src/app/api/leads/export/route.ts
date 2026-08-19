import { createClient } from "@/lib/supabase/server";
import { applyFilters, parseFilters } from "@/lib/filters";

/**
 * Export the current filter set as CSV.
 *
 * The columns are the ones a caller actually needs in front of them, in the
 * shape discussed for the outreach hand-off: keyed on business_id, carrying the
 * optional channels where they exist without pretending they are the route in.
 */
const COLUMNS = [
  "business_id",
  "name",
  "category",
  "family",
  "city",
  "state",
  "phone",
  "phone_kind",
  "whatsapp",
  "email",
  "website",
  "domain",
  "maps_url",
  "rating",
  "reviews",
  "capability_score",
  "band",
  "critical_gaps",
  "total_gaps",
  "top_gap",
  "site_verdict",
  "audit_score",
  "opener",
  "talking_point",
  "status",
  "attempts",
  "last_called_at",
  "next_action_at",
  "report_file",
] as const;

const MAX_ROWS = 20000;

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.join("; ") : String(v);
  // Prefix anything Excel would treat as a formula. A business named
  // "=Best Cafe" should not become a spreadsheet expression.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response("Not signed in", { status: 401 });

  const url = new URL(req.url);
  const f = parseFilters(url.searchParams);

  const { data, error } = await applyFilters(
    supabase.from("v_lead").select(COLUMNS.join(", ")),
    f,
  ).range(0, MAX_ROWS - 1);

  if (error) return new Response(`Export failed: ${error.message}`, { status: 500 });

  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  const lines = [
    COLUMNS.join(","),
    ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(",")),
  ];

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(
    // BOM so Excel on Windows reads the UTF-8 correctly. The source CSVs for
    // this project had one, and dropping it is how business names with
    // non-ASCII characters end up mangled.
    "\uFEFF" + lines.join("\r\n"),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="call_list_IN_${stamp}.csv"`,
      },
    },
  );
}
