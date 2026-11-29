import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/integrations/supabase/types";
import { photoExtension } from "@/lib/photo-host";
import { presignR2Put, r2ConfigFromEnv } from "@/lib/r2-presign";

const schema = z.object({
  accessToken: z.string().min(20).max(4000),
  contentType: z.string().max(100),
});

/**
 * Admin only: gives the browser a short-lived link to upload one product photo straight to Cloudflare R2.
 * The caller's sign-in is checked against the same `has_role(..., 'admin')` rule the admin pages use.
 */
export const createPhotoUploadUrl = createServerFn({ method: "POST" })
  .inputValidator((input: z.input<typeof schema>) => schema.parse(input))
  .handler(async ({ data }) => {
    const ext = photoExtension(data.contentType);
    if (!ext) throw new Error("Please use a JPG, PNG or WebP photo.");

    const cfg = r2ConfigFromEnv(process.env);
    if (!cfg) {
      throw new Error(
        "Cloudflare R2 isn't set up on this site yet. Add the four R2 settings in Vercel, redeploy, then try again.",
      );
    }

    const url = process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"];
    const key =
      process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("The shop's database address is missing.");

    const sb = createClient<Database>(url, key, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
    });
    const { data: who, error } = await sb.auth.getUser(data.accessToken);
    if (error || !who.user) throw new Error("Please sign in again.");
    const { data: isAdmin } = await sb.rpc("has_role", { _user_id: who.user.id, _role: "admin" });
    if (isAdmin !== true) throw new Error("Only the shop owner can upload photos.");

    const path = `products/${crypto.randomUUID()}.${ext}`;
    return { uploadUrl: await presignR2Put(cfg, path), ref: `r2:${path}` };
  });
