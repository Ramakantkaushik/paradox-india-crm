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
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // This CRM holds scraped contact details for 230,033 businesses.
          // It should never appear in a search index.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
