import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { checkEnv, configErrorResponse } from "@/lib/env";

/**
 * Refreshes the Supabase session on every request and gates the app behind a
 * login. RLS is the real boundary — this only spares a signed-out visitor a
 * screenful of empty tables.
 *
 * Named `proxy` in `src/proxy.ts`: Next 16 deprecated the `middleware` file
 * convention. The runtime resolves proxy -> middleware -> default export.
 */

// Paths that must work without a session:
//   /login, /auth  the way in
//   /api/twilio    Twilio calls these with no session; they verify by signature
//   /r/            the share link a business opens to read their own review,
//                  authenticated by an expiring, revocable token
//   /api/health    must answer even when the app is misconfigured
const PUBLIC_PATHS = ["/login", "/auth", "/api/twilio", "/r/", "/api/health"];

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Configuration is checked before anything is constructed. createServerClient
  // throws on an undefined URL, and since this runs on every request a single
  // missing variable turned into a blank 500 across the entire site — including
  // the login page, so there was nothing to read and nothing to fix from.
  const env = checkEnv();
  if (!env.ok) {
    if (path === "/api/health") return NextResponse.next({ request });
    return configErrorResponse(env.missing);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // getUser rather than getSession: it validates the token with the auth server
  // instead of trusting a cookie that could have been tampered with.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Remember where they were headed so login can return them there.
    url.searchParams.set("next", path + (request.nextUrl.search || ""));
    return NextResponse.redirect(url);
  }

  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and image optimisation. Matching those
     * would run an auth round trip for every icon on every page load.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
