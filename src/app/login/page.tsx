import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Sign in — Paradox" };

async function signIn(formData: FormData) {
  "use server";

  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/dashboard");
  const mode = String(formData.get("mode") ?? "signin");

  if (!email || !password) {
    redirect(`/login?error=${encodeURIComponent("Email and password are required.")}`);
  }

  const supabase = await createClient();

  if (mode === "signup") {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      redirect(`/login?error=${encodeURIComponent(error.message)}`);
    }
    // This project requires email confirmation, so signUp returns a user with no
    // session. Saying "check your email" is the honest outcome; silently
    // redirecting to a login that then fails looks like a broken password.
    if (!data.session) {
      redirect(
        `/login?notice=${encodeURIComponent(
          "Account created. Confirm the address from the email Supabase just sent, then sign in. " +
            "If no mail arrives, create the account with etl/create_admin.py instead.",
        )}`,
      );
    }
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      redirect(`/login?error=${encodeURIComponent(error.message)}`);
    }
  }

  // Only allow relative paths through, so ?next= cannot be used to bounce
  // someone to an external site after a successful login.
  redirect(next.startsWith("/") ? next : "/dashboard");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; next?: string }>;
}) {
  const { error, notice, next } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            The Paradox
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            India Outreach
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            230,033 businesses · 7,449 reports · phone-first
          </p>
        </div>

        <form
          action={signIn}
          className="rounded-lg border border-line bg-panel p-5"
        >
          <input type="hidden" name="next" value={next ?? "/dashboard"} />

          {error && (
            <p
              role="alert"
              className="mb-4 rounded border border-flag/30 bg-flag-wash px-3 py-2 text-xs text-flag"
            >
              {error}
            </p>
          )}

          {notice && (
            <p
              role="status"
              className="mb-4 rounded border border-accent/30 bg-accent-wash px-3 py-2 text-xs leading-relaxed text-accent"
            >
              {notice}
            </p>
          )}

          <label className="block text-xs font-semibold text-muted" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="mt-1.5 w-full rounded border border-line px-3 py-2 text-sm"
          />

          <label
            className="mt-4 block text-xs font-semibold text-muted"
            htmlFor="password"
          >
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="current-password"
            className="mt-1.5 w-full rounded border border-line px-3 py-2 text-sm"
          />

          <button
            type="submit"
            name="mode"
            value="signin"
            className="mt-5 w-full rounded bg-accent px-3 py-2.5 text-sm font-semibold text-white hover:opacity-90"
          >
            Sign in
          </button>

          {/* The first account created becomes the admin, by the trigger on
              auth.users. After that, sign-up simply makes an agent. */}
          <button
            type="submit"
            name="mode"
            value="signup"
            className="mt-2 w-full rounded border border-line px-3 py-2 text-xs font-semibold text-muted hover:border-accent hover:text-accent"
          >
            Create the first account
          </button>
        </form>
      </div>
    </main>
  );
}
