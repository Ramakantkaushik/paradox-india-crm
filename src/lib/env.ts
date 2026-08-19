/**
 * Environment configuration, checked in one place.
 *
 * The first Vercel deploy returned a bare "Internal Server Error" on every
 * route, including /login. The cause was that createServerClient() throws when
 * the Supabase URL is undefined, and it is called from proxy.ts — so a missing
 * environment variable took out every request and reported nothing useful.
 *
 * A deployment that is misconfigured should say so.
 */

export type EnvStatus = {
  ok: boolean;
  missing: string[];
  supabaseUrl: string;
  supabaseAnonKey: string;
};

/** Only what the app cannot render a single page without. */
const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

export function checkEnv(): EnvStatus {
  const missing = REQUIRED.filter((k) => !(process.env[k] ?? "").trim());
  return {
    ok: missing.length === 0,
    missing,
    supabaseUrl: (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim(),
    supabaseAnonKey: (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim(),
  };
}

/**
 * A readable page instead of a 500. Deliberately lists only variable *names* —
 * never values — because this renders before any authentication exists.
 */
export function configErrorResponse(missing: string[]): Response {
  const rows = missing.map((m) => `<li><code>${m}</code></li>`).join("");
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Not configured</title>
<style>
 body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F7F9FA;
  color:#15181C;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
 main{max-width:34rem;padding:2.5rem}
 h1{font-size:1.25rem;margin:0 0 .75rem}
 p{color:#5C646E;margin:0 0 .75rem}
 ul{color:#C0341C;margin:.5rem 0 1rem;padding-left:1.25rem}
 code{background:#fff;border:1px solid #E3E7EB;border-radius:3px;padding:1px 5px;
  font:13px ui-monospace,Menlo,Consolas,monospace}
</style></head><body><main>
<h1>This deployment is not configured yet</h1>
<p>These environment variables are missing:</p>
<ul>${rows}</ul>
<p>Add them in the Vercel project under Settings → Environment Variables, for
Production, then redeploy. <code>/api/health</code> reports what is set without
revealing any values.</p>
</main></body></html>`,
    {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
