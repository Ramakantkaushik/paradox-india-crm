import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Serve a generated report page to a signed-in agent.
 *
 * Proxied rather than redirected to a signed URL: a signed URL can be forwarded
 * to anyone, and these pages contain a named business's audit alongside a
 * promise that their data was not shared.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return new Response("Not signed in", { status: 401 });

  const { file } = await params;
  const name = decodeURIComponent(file);

  // Only serve paths the database vouches for. Without this the parameter is a
  // path-traversal handle into the whole bucket.
  const { data: report } = await supabase
    .from("reports")
    .select("storage_path, business_id")
    .eq("report_file", name)
    .maybeSingle();

  if (!report?.storage_path) {
    return new Response("No such report", { status: 404 });
  }

  const { data: blob, error } = await createAdminClient()
    .storage.from("reports")
    .download(report.storage_path);

  if (error || !blob) {
    return new Response(`Report not in storage: ${error?.message ?? "missing"}`, {
      status: 404,
    });
  }

  return new Response(await blob.text(), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, max-age=600",
      "X-Robots-Tag": "noindex, nofollow",
      // These pages are inline CSS and markup with no scripts. Denying scripts
      // outright means a report can never execute anything against this origin,
      // where the operator's session cookie lives.
      //
      // frame-ancestors 'self' lets the lead page embed it so the operator can
      // read it during the call, while still refusing any other site.
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; " +
        "font-src https: data:; base-uri 'none'; form-action 'none'; " +
        "frame-ancestors 'self'",
    },
  });
}
