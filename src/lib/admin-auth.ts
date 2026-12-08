import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

/**
 * SERVER ONLY. Checks that the caller's sign-in belongs to a shop admin (the same `has_role(..., 'admin')`
 * rule the admin pages use) and returns a database client that acts as that admin, so row rules still apply.
 */
export async function adminClientFor(accessToken: string) {
  const url = process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("The shop's database address is missing.");

  const sb = createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data: who, error } = await sb.auth.getUser(accessToken);
  if (error || !who.user) throw new Error("Please sign in again.");
  const { data: isAdmin } = await sb.rpc("has_role", { _user_id: who.user.id, _role: "admin" });
  if (isAdmin !== true) throw new Error("Only the shop owner can do this.");
  return sb;
}
