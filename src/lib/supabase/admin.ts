import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Service-role client. Bypasses every RLS policy, so it is confined to two jobs
 * that genuinely cannot be done as the signed-in user:
 *
 *   - signing URLs for objects in the private `reports` bucket
 *   - writing Twilio webhook results, which arrive with no session at all
 *
 * Never import this into a client component. The key has no NEXT_PUBLIC_ prefix
 * so it is not in the browser bundle, and this module throws on the client to
 * make an accidental import fail loudly instead of silently shipping nothing.
 */
export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("createAdminClient() must never run in the browser");
  }

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  }

  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
