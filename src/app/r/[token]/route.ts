import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The public share link: what a business opens after we WhatsApp them their
 * review. No session — the recipient has no account here — so the token is the
 * credential. It is unguessable, expires, and can be revoked.
 *
 * record_share_view() validates and resolves in one step and returns the storage
 * path only when the token is live, so this route cannot accidentally serve an
 * expired report by checking and fetching separately. It also records the open,
 * which is the signal the CRM surfaces as "they read it".
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;

  if (!token || token.length < 16 || token.length > 128) {
    return page("This link is not valid.", 404);
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("record_share_view", { p_token: token });

  const result = data as {
    ok: boolean;
    reason?: string;
    storage_path?: string;
  } | null;

  if (error) {
    return page("Something went wrong opening this page.", 500);
  }

  if (!result?.ok) {
    // Deliberately vague about which of the three it was. Distinguishing
    // "expired" from "never existed" would let someone probe for live tokens.
    const message =
      result?.reason === "expired" || result?.reason === "revoked"
        ? "This link has expired. Reply to the message and we will send a fresh one."
        : "This link is not valid.";
    return page(message, 404);
  }

  const { data: blob, error: dlError } = await admin.storage
    .from("reports")
    .download(result.storage_path!);

  if (dlError || !blob) {
    return page("The review could not be loaded just now.", 404);
  }

  return new Response(await blob.text(), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Never cached by a shared proxy: a revoked link must actually stop working.
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; " +
        "font-src https: data:; base-uri 'none'; form-action 'none'; " +
        "frame-ancestors 'none'",
    },
  });
}

/** A plain, self-contained page. The recipient is a stranger, not an operator. */
function page(message: string, status: number): Response {
  return new Response(
    `<!DOCTYPE html><html lang="en-IN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>Website review</title>
<style>
 body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F7F9FA;
  color:#15181C;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
 main{max-width:30rem;padding:2.5rem;text-align:center}
 h1{font-size:1.25rem;margin:0 0 .5rem}
 p{color:#5C646E;margin:0}
 a{color:#0E7490}
</style></head><body><main>
<h1>Website review</h1>
<p>${message}</p>
<p style="margin-top:1.5rem;font-size:.875rem">
  <a href="mailto:ramakant@theparadox.online">ramakant@theparadox.online</a>
</p>
</main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    },
  );
}
