import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NavLinks } from "@/components/nav-links";

async function signOut() {
  "use server";
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: agent } = await supabase
    .from("agents")
    .select("full_name, role, daily_call_target")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
          <Link href="/dashboard" className="shrink-0">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
              Paradox
            </span>
            <span className="ml-2 text-sm font-semibold">India Outreach</span>
          </Link>

          <NavLinks />

          <form action={signOut} className="ml-auto flex items-center gap-3">
            <span className="hidden text-xs text-faint sm:inline">
              {agent?.full_name ?? user.email}
              {agent?.role === "admin" && " · admin"}
            </span>
            <button
              type="submit"
              className="rounded border border-line px-2.5 py-1 text-xs text-muted hover:border-flag hover:text-flag"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-5">{children}</main>
    </div>
  );
}
