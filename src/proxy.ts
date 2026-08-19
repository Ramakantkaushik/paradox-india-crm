import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session on every request and gates the app behind a
 * login. RLS is the real boundary — this only spares a signed-out visitor a
 * screenful of empty tables.
 *
 * Twilio webhooks are excluded: they arrive from Twilio with no session, and are
 * authenticated by request signature in the route handler instead.
 *
 * Named `proxy` in `src/proxy.ts`: Next 16 deprecated the `middleware` file
 * convention. The runtime resolves proxy -> middleware -> default export.
 */
// /r/ is the share link a business opens after we WhatsApp it their review. It
// is authenticated by an unguessable, expiring, revocable token instead of a
// session, because the recipient has no account here.
const PUBLIC_PATHS = ["/login", "/auth", "/api/twilio", "/r/"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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
    },
  );

  // getUser rather than getSession: it validates the token with the auth server
  // instead of trusting a cookie that could have been tampered with.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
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
