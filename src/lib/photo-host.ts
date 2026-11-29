/**
 * Product photos kept in the Cloudflare R2 bucket.
 *
 * The database stores a short reference such as `r2:products/dress-1.webp` (not the full address),
 * so moving the bucket to your own domain later only means changing the base address below.
 * The address is public by design; R2 secret keys must never go in this file or in any VITE_ variable.
 */
const DEFAULT_PHOTOS_BASE_URL = "https://pub-585d21efee1a4b65810f21339fb3f809.r2.dev";

/** Public address photos are served from. Set VITE_PHOTOS_BASE_URL to override (for example your own domain). */
export const PHOTOS_BASE_URL = String(
  import.meta.env["VITE_PHOTOS_BASE_URL"] || DEFAULT_PHOTOS_BASE_URL,
).replace(/\/+$/, "");

const PREFIX = "r2:";

/** True when a stored photo value points at a file in the R2 bucket. */
export const isR2Ref = (v: string) => v.startsWith(PREFIX);

/** Full web address of a file in the bucket. */
export const r2Url = (key: string) => `${PHOTOS_BASE_URL}/${key.replace(/^\/+/, "")}`;

/** Turns `r2:` references into web addresses; ordinary web links and shop-hosted paths pass through unchanged. */
export const resolvePhotoRef = (v: string) => (isR2Ref(v) ? r2Url(v.slice(PREFIX.length)) : v);

/**
 * Cleans what an owner typed into an "R2 photo" box: a file name (`products/a.webp`), a full bucket address,
 * or any other web link. Bucket files are saved as `r2:` references. Blank input gives null.
 */
export function toPhotoRef(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  if (isR2Ref(v)) return PREFIX + v.slice(PREFIX.length).replace(/^\/+/, "");
  if (v.startsWith(PHOTOS_BASE_URL + "/")) return PREFIX + v.slice(PHOTOS_BASE_URL.length + 1);
  if (/^(https?:)?\/\//i.test(v)) return v;
  return PREFIX + v.replace(/^\/+/, "");
}

const PHOTO_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/** File ending for a photo type the shop accepts (JPG, PNG, WebP, GIF, AVIF), or null for anything else. */
export const photoExtension = (contentType: string) =>
  PHOTO_EXTENSIONS[contentType.split(";")[0]!.trim().toLowerCase()] ?? null;
