import { describe, expect, it } from "vitest";

import { isStoredFile } from "./catalog";
import { isR2Ref, PHOTOS_BASE_URL, r2Url, resolvePhotoRef, toPhotoRef } from "./photo-host";

describe("R2 photo host", () => {
  it("has a base address without a trailing slash", () => {
    expect(PHOTOS_BASE_URL).toMatch(/^https:\/\//);
    expect(PHOTOS_BASE_URL.endsWith("/")).toBe(false);
  });

  it("turns r2: references into bucket addresses and leaves other values alone", () => {
    expect(resolvePhotoRef("r2:products/a.webp")).toBe(`${PHOTOS_BASE_URL}/products/a.webp`);
    expect(r2Url("/products/a.webp")).toBe(`${PHOTOS_BASE_URL}/products/a.webp`);
    expect(resolvePhotoRef("https://x.co/a.jpg")).toBe("https://x.co/a.jpg");
    expect(resolvePhotoRef("/products/p-ankara-tote.jpg")).toBe("/products/p-ankara-tote.jpg");
    expect(isR2Ref("r2:a.jpg")).toBe(true);
    expect(isR2Ref("a.jpg")).toBe(false);
  });

  it("never treats an R2 reference as a private upload to sign", () => {
    expect(isStoredFile("r2:products/a.webp")).toBe(false);
    expect(isStoredFile("abc.jpg")).toBe(true);
  });

  it("cleans what the owner types", () => {
    expect(toPhotoRef("   ")).toBeNull();
    expect(toPhotoRef("products/a.webp")).toBe("r2:products/a.webp");
    expect(toPhotoRef(" /products/a.webp ")).toBe("r2:products/a.webp");
    expect(toPhotoRef("r2:/products/a.webp")).toBe("r2:products/a.webp");
    expect(toPhotoRef(`${PHOTOS_BASE_URL}/products/a.webp`)).toBe("r2:products/a.webp");
    expect(toPhotoRef("https://other.co/a.jpg")).toBe("https://other.co/a.jpg");
  });
});
