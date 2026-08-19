import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // The ETL and the old Flask calling app live in this repo but are not part of
  // the deployment. Keeping them out of tracing stops Vercel bundling them.
  outputFileTracingExcludes: {
    "*": ["./etl/**", "./Twilio number call setup/**", "./supabase/**"],
  },

  async headers() {
    return [
      {
        // Everything except the report endpoints. The lead page embeds a
        // report in an iframe so it can be read during the call, and a blanket
        // X-Frame-Options: DENY would block that. Excluding those two paths here
        // keeps DENY on every actual app page instead of weakening it globally
        // to SAMEORIGIN.
        source: "/((?!api/report/|r/).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // This CRM holds scraped contact details for 230,033 businesses.
          // It should never appear in a search index.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/api/report/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // The public share link. Not framed by us, and must never be indexed:
        // it shows a named business their own audit.
        source: "/r/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
