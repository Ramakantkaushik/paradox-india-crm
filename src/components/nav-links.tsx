"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/queue", label: "Call queue" },
  { href: "/leads", label: "Leads" },
  { href: "/calls", label: "Call log" },
  { href: "/reports", label: "Reports" },
  { href: "/settings", label: "Settings" },
];

export function NavLinks() {
  const path = usePathname();

  return (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
      {LINKS.map((l) => {
        const active = path === l.href || path.startsWith(l.href + "/");
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`rounded px-2.5 py-1 text-sm transition-colors ${
              active
                ? "bg-accent-wash font-semibold text-accent"
                : "text-muted hover:text-ink"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
