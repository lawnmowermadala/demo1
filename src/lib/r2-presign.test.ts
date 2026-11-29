import { describe, expect, it } from "vitest";

import { photoExtension } from "./photo-host";
import { presignR2Put, r2ConfigFromEnv } from "./r2-presign";

const env = {
  R2_ACCOUNT_ID: " acc123 ",
  R2_ACCESS_KEY_ID: "AKIATESTKEY",
  R2_SECRET_ACCESS_KEY: "super-secret-value",
  R2_BUCKET: "tsholo-photos",
};

describe("R2 upload links", () => {
  it("reads the four settings, trimming spaces", () => {
    expect(r2ConfigFromEnv(env)).toEqual({
      accountId: "acc123",
      accessKeyId: "AKIATESTKEY",
      secretAccessKey: "super-secret-value",
      bucket: "tsholo-photos",
    });
  });

  it("returns null when any setting is missing or blank", () => {
    expect(r2ConfigFromEnv({})).toBeNull();
    expect(r2ConfigFromEnv({ ...env, R2_BUCKET: undefined })).toBeNull();
    expect(r2ConfigFromEnv({ ...env, R2_SECRET_ACCESS_KEY: "  " })).toBeNull();
  });

  it("makes a short-lived signed upload link that does not contain the secret key", async () => {
    const cfg = r2ConfigFromEnv(env)!;
    const link = new URL(await presignR2Put(cfg, "products/abc.jpg"));
    expect(link.host).toBe("acc123.r2.cloudflarestorage.com");
    expect(link.pathname).toBe("/tsholo-photos/products/abc.jpg");
    expect(link.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(link.searchParams.get("X-Amz-Credential")).toMatch(
      /^AKIATESTKEY\/\d{8}\/auto\/s3\/aws4_request$/,
    );
    expect(link.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(link.toString()).not.toContain("super-secret-value");
  });

  it("only accepts photo types the shop can show", () => {
    expect(photoExtension("image/jpeg")).toBe("jpg");
    expect(photoExtension("image/PNG; charset=binary")).toBe("png");
    expect(photoExtension("image/webp")).toBe("webp");
    expect(photoExtension("application/pdf")).toBeNull();
    expect(photoExtension("")).toBeNull();
  });
});
