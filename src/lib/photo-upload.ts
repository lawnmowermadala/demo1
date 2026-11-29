import { supabase } from "@/integrations/supabase/client";
import { photoExtension } from "@/lib/photo-host";
import { createPhotoUploadUrl } from "@/lib/photo-upload.functions";

/** Uploads one product photo to the Cloudflare R2 bucket and returns its `r2:` reference to save on the product. */
export async function uploadPhotoToR2(file: File): Promise<string> {
  if (!photoExtension(file.type)) throw new Error("Please use a JPG, PNG or WebP photo.");
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Please sign in again.");

  const { uploadUrl, ref } = await createPhotoUploadUrl({
    data: { accessToken, contentType: file.type },
  });

  let res: Response;
  try {
    res = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
    });
  } catch {
    throw new Error(
      "Couldn't reach Cloudflare R2. Check that the bucket's CORS settings allow this website.",
    );
  }
  if (!res.ok) {
    throw new Error(
      `Cloudflare R2 refused the photo (error ${res.status}). Check the R2 token and bucket name in Vercel.`,
    );
  }
  return ref;
}
