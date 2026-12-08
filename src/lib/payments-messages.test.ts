import { describe, expect, it } from "vitest";

import {
  kindForStatus,
  orderMessage,
  sendWhatsApp,
  toWhatsAppNumber,
  verifyMetaSignature,
} from "./whatsapp";
import { parsePaymentSucceeded, toCents, verifyYocoSignature, yocoSecretFromEnv } from "./yoco";

const enc = new TextEncoder();
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(keyBytes: Uint8Array<ArrayBuffer>, data: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, enc.encode(data));
}

describe("Yoco webhook signature", () => {
  const keyBytes = enc.encode("a-test-signing-secret-32-bytes!!");
  const secret = "whsec_" + btoa(String.fromCharCode(...keyBytes));
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);
  const body = JSON.stringify({ type: "payment.succeeded", payload: { amount: 129900 } });
  const sign = async (id = "evt_1", t = ts, b = body) =>
    "v1," + b64(await hmac(keyBytes, `${id}.${t}.${b}`));

  it("accepts a correctly signed, recent request", async () => {
    const signature = await sign();
    expect(
      await verifyYocoSignature({
        secret,
        id: "evt_1",
        timestamp: ts,
        signature,
        body,
        nowMs: now,
      }),
    ).toBe(true);
  });

  it("accepts when the header lists several signatures and one matches", async () => {
    const signature = `v1,AAAA ${await sign()}`;
    expect(
      await verifyYocoSignature({
        secret,
        id: "evt_1",
        timestamp: ts,
        signature,
        body,
        nowMs: now,
      }),
    ).toBe(true);
  });

  it("rejects a changed body, a wrong secret, missing headers and a replayed old request", async () => {
    const signature = await sign();
    const base = { secret, id: "evt_1", timestamp: ts, signature, body, nowMs: now };
    expect(await verifyYocoSignature({ ...base, body: body.replace("129900", "100") })).toBe(false);
    expect(await verifyYocoSignature({ ...base, id: "evt_2" })).toBe(false);
    expect(
      await verifyYocoSignature({
        ...base,
        secret: "whsec_" + btoa("some-other-secret-bytes-here-xx"),
      }),
    ).toBe(false);
    expect(await verifyYocoSignature({ ...base, signature: null })).toBe(false);
    expect(await verifyYocoSignature({ ...base, id: null })).toBe(false);
    expect(await verifyYocoSignature({ ...base, signature: "v2," + signature.slice(3) })).toBe(
      false,
    );
    expect(await verifyYocoSignature({ ...base, nowMs: now + 10 * 60 * 1000 })).toBe(false);
    expect(await verifyYocoSignature({ ...base, secret: "whsec_!!!not-base64" })).toBe(false);
  });
});

describe("Yoco events and amounts", () => {
  it("reads a successful payment, with or without our order number", () => {
    expect(
      parsePaymentSucceeded({
        type: "payment.succeeded",
        payload: {
          status: "succeeded",
          amount: 129900,
          metadata: { checkoutId: "ch_1", orderNumber: "1042" },
        },
      }),
    ).toEqual({ checkoutId: "ch_1", orderNumber: 1042, amountCents: 129900 });
    expect(
      parsePaymentSucceeded({
        type: "payment.succeeded",
        payload: { amount: 5000, metadata: { checkoutId: "ch_2" } },
      }),
    ).toEqual({ checkoutId: "ch_2", orderNumber: null, amountCents: 5000 });
  });

  it("ignores other events, failed payments and junk order numbers", () => {
    expect(parsePaymentSucceeded({ type: "refund.succeeded", payload: {} })).toBeNull();
    expect(
      parsePaymentSucceeded({ type: "payment.succeeded", payload: { status: "failed" } }),
    ).toBeNull();
    expect(parsePaymentSucceeded(null)).toBeNull();
    const junk = parsePaymentSucceeded({
      type: "payment.succeeded",
      payload: { amount: 1.5, metadata: { orderNumber: "12; DROP" } },
    });
    expect(junk).toEqual({ checkoutId: null, orderNumber: null, amountCents: null });
  });

  it("converts rand to cents without rounding errors", () => {
    expect(toCents(1299)).toBe(129900);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents("249.00" as unknown as number)).toBe(24900);
  });

  it("only turns payments on when a key is set", () => {
    expect(yocoSecretFromEnv({})).toBeNull();
    expect(yocoSecretFromEnv({ YOCO_SECRET_KEY: "  " })).toBeNull();
    expect(yocoSecretFromEnv({ YOCO_SECRET_KEY: " sk_test_x " })).toBe("sk_test_x");
  });
});

describe("WhatsApp numbers and messages", () => {
  it("turns South African numbers into WhatsApp format", () => {
    expect(toWhatsAppNumber("082 123 4567")).toBe("27821234567");
    expect(toWhatsAppNumber("+27 82 123 4567")).toBe("27821234567");
    expect(toWhatsAppNumber("27821234567")).toBe("27821234567");
    expect(toWhatsAppNumber("0027821234567")).toBe("27821234567");
    expect(toWhatsAppNumber("821234567")).toBe("27821234567");
    expect(toWhatsAppNumber("+44 7911 123456")).toBe("447911123456");
  });

  it("refuses numbers that can't be right", () => {
    expect(toWhatsAppNumber("")).toBeNull();
    expect(toWhatsAppNumber("12345")).toBeNull();
    expect(toWhatsAppNumber("0123456")).toBeNull();
    expect(toWhatsAppNumber("1".repeat(20))).toBeNull();
  });

  it("only messages statuses the customer should hear about", () => {
    expect(kindForStatus("paid")).toBe("paid");
    expect(kindForStatus("shipped")).toBe("shipped");
    expect(kindForStatus("awaiting_payment")).toBeNull();
    expect(kindForStatus("cancelled")).toBeNull();
  });

  it("writes the messages with the order details", () => {
    const m = orderMessage("paid", {
      orderNumber: 1042,
      customerName: "Thandi Mokoena",
      total: 1299,
    });
    expect(m.text).toContain("Hi Thandi");
    expect(m.text).toContain("#1042");
    expect(m.text).toContain("R1299.00");
    expect(m.template).toEqual({
      name: "tsholo_order_paid",
      params: ["Thandi", "1042", "R1299.00"],
    });
    expect(
      orderMessage("shipped", { orderNumber: 7, customerName: "  ", total: 5 }).text,
    ).toContain("Hi there");
    expect(
      orderMessage("driver_new_order", { orderNumber: 7, customerName: "Sam K", total: 249 }).text,
    ).toBe("New paid order #7 - Sam K - R249.00");
  });

  it("sends nothing, and doesn't fail, while WhatsApp isn't set up or the number is bad", async () => {
    const msg = orderMessage("paid", { orderNumber: 1, customerName: "A", total: 10 });
    expect(await sendWhatsApp("0821234567", msg, {})).toEqual({
      sent: false,
      reason: "not configured",
    });
    const set = { WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "p" };
    expect(await sendWhatsApp("123", msg, set)).toEqual({ sent: false, reason: "bad number" });
  });
});

describe("Meta webhook signature", () => {
  const appSecret = "meta-app-secret";
  const body = '{"entry":[]}';

  it("accepts a body signed with the app secret and rejects everything else", async () => {
    const good = "sha256=" + hex(await hmac(enc.encode(appSecret), body));
    expect(await verifyMetaSignature(appSecret, body, good)).toBe(true);
    expect(await verifyMetaSignature(appSecret, body + " ", good)).toBe(false);
    expect(await verifyMetaSignature("other-secret", body, good)).toBe(false);
    expect(await verifyMetaSignature(appSecret, body, null)).toBe(false);
    expect(await verifyMetaSignature(appSecret, body, "sha256=zz")).toBe(false);
    expect(await verifyMetaSignature(appSecret, body, good.replace("sha256=", ""))).toBe(false);
  });
});
