/**
 * Server-side helper that makes short-lived upload links for the Cloudflare R2 photo bucket.
 *
 * Settings (add these in Vercel > Project > Settings > Environment Variables, never with a VITE_ prefix):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 */
import { AwsClient } from "aws4fetch";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/** Reads the R2 settings; returns null when any of the four is missing so callers can show a friendly message. */
export function r2ConfigFromEnv(env: Record<string, string | undefined>): R2Config | null {
  const accountId = env["R2_ACCOUNT_ID"]?.trim();
  const accessKeyId = env["R2_ACCESS_KEY_ID"]?.trim();
  const secretAccessKey = env["R2_SECRET_ACCESS_KEY"]?.trim();
  const bucket = env["R2_BUCKET"]?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** A web address the browser can PUT one photo to, valid for a few minutes. The secret key never leaves the server. */
export async function presignR2Put(
  cfg: R2Config,
  key: string,
  expiresSeconds = 300,
): Promise<string> {
  const aws = new AwsClient({
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const url = new URL(`https://${cfg.accountId}.r2.cloudflarestorage.com/${cfg.bucket}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  const signed = await aws.sign(url.toString(), { method: "PUT", aws: { signQuery: true } });
  return signed.url;
}
