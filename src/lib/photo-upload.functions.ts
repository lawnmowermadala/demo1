import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { adminClientFor } from "@/lib/admin-auth";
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

    await adminClientFor(data.accessToken);

    const path = `products/${crypto.randomUUID()}.${ext}`;
    return { uploadUrl: await presignR2Put(cfg, path), ref: `r2:${path}` };
  });
