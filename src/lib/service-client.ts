import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

/**
 * SERVER ONLY. A database client with full access, used by the payment webhook to mark an order paid.
 * Returns null while SUPABASE_SERVICE_ROLE_KEY isn't set, so callers can skip cleanly.
 * Never import this from browser code or from shopper-facing functions (placeOrder, getStorefront).
 */
export function serviceClient() {
  const url = process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}
