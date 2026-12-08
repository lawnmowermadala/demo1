/**
 * Yoco online payments (server side).
 *
 * Nothing here runs until YOCO_SECRET_KEY is set. Settings (Vercel > Settings > Environment Variables):
 *   YOCO_SECRET_KEY       sk_test_... while testing, sk_live_... when you go live (Secret)
 *   YOCO_WEBHOOK_SECRET   whsec_... returned once when you register the webhook with Yoco (Secret)
 *   SITE_URL              optional, e.g. https://yourshop.co.za, used for the pages Yoco sends customers back to
 */
export const YOCO_API = "https://payments.yoco.com/api";

/** Yoco does not accept payments under R2.00. */
export const YOCO_MIN_CENTS = 200;

export const yocoSecretFromEnv = (env: Record<string, string | undefined>) =>
  env["YOCO_SECRET_KEY"]?.trim() || null;

export const toCents = (rand: number) => Math.round(Number(rand) * 100);

export interface YocoCheckout {
  id: string;
  redirectUrl: string;
}

/** Only ever send customers to a secure Yoco address. */
const isYocoUrl = (v: string) => {
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" && (u.hostname === "yoco.com" || u.hostname.endsWith(".yoco.com"))
    );
  } catch {
    return false;
  }
};

/** Starts a Yoco checkout for one order. The amount is the order total the database calculated, in cents. */
export async function createYocoCheckout(
  secret: string,
  o: {
    amountCents: number;
    orderNumber: number;
    successUrl: string;
    cancelUrl: string;
    failureUrl: string;
  },
): Promise<YocoCheckout> {
  const res = await fetch(`${YOCO_API}/checkouts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `tsholo-order-${o.orderNumber}`,
    },
    body: JSON.stringify({
      amount: o.amountCents,
      currency: "ZAR",
      successUrl: o.successUrl,
      cancelUrl: o.cancelUrl,
      failureUrl: o.failureUrl,
      metadata: { orderNumber: String(o.orderNumber) },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => null)) as {
    id?: unknown;
    redirectUrl?: unknown;
  } | null;
  if (!res.ok || !data || typeof data.id !== "string" || typeof data.redirectUrl !== "string") {
    console.error("Yoco checkout failed", res.status, data);
    throw new Error("Yoco checkout failed");
  }
  if (!isYocoUrl(data.redirectUrl)) {
    console.error("Yoco returned an unexpected payment address", data.redirectUrl);
    throw new Error("Yoco checkout failed");
  }
  return { id: data.id, redirectUrl: data.redirectUrl };
}

/**
 * Looks up a checkout we created, to read back its order number. Used only when the payment event does not
 * carry our order number itself. Best effort: returns null if Yoco doesn't answer as expected.
 */
export async function getYocoCheckoutOrderNumber(
  secret: string,
  checkoutId: string,
): Promise<number | null> {
  try {
    const res = await fetch(`${YOCO_API}/checkouts/${encodeURIComponent(checkoutId)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { metadata?: Record<string, unknown> };
    return asOrderNumber(data.metadata?.["orderNumber"]);
  } catch {
    return null;
  }
}

function asOrderNumber(v: unknown): number | null {
  const n =
    typeof v === "string" && /^\d{1,9}$/.test(v.trim())
      ? Number(v)
      : typeof v === "number"
        ? v
        : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

const b64decode = (s: string): Uint8Array<ArrayBuffer> | null => {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

/**
 * Checks that a webhook really came from Yoco. Yoco signs `{webhook-id}.{webhook-timestamp}.{raw body}` with
 * HMAC-SHA256 using the whsec_ secret (base64 part). The signature header can hold several `v1,<signature>`
 * entries; any one matching is enough. Old timestamps are refused so a captured request can't be replayed.
 */
export async function verifyYocoSignature(o: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  nowMs?: number;
  toleranceSeconds?: number;
}): Promise<boolean> {
  if (!o.id || !o.timestamp || !o.signature) return false;
  const ts = Number(o.timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = (o.nowMs ?? Date.now()) / 1000;
  if (Math.abs(now - ts) > (o.toleranceSeconds ?? 180)) return false;

  const keyBytes = b64decode(o.secret.replace(/^whsec_/, ""));
  if (!keyBytes || keyBytes.length === 0) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = new TextEncoder().encode(`${o.id}.${o.timestamp}.${o.body}`);

  for (const part of o.signature.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const sigBytes = b64decode(sig);
    // subtle.verify compares in constant time.
    if (sigBytes && (await crypto.subtle.verify("HMAC", key, sigBytes, signed))) return true;
  }
  return false;
}

export interface SucceededPayment {
  checkoutId: string | null;
  orderNumber: number | null;
  amountCents: number | null;
}

/** Reads a Yoco event. Returns null unless it is a successful payment. */
export function parsePaymentSucceeded(event: unknown): SucceededPayment | null {
  const e = event as { type?: unknown; payload?: Record<string, unknown> } | null;
  if (!e || e.type !== "payment.succeeded" || !e.payload) return null;
  const p = e.payload;
  if (p["status"] !== undefined && p["status"] !== "succeeded") return null;
  const meta = (p["metadata"] ?? {}) as Record<string, unknown>;
  return {
    checkoutId: typeof meta["checkoutId"] === "string" ? meta["checkoutId"] : null,
    orderNumber: asOrderNumber(meta["orderNumber"]),
    amountCents:
      typeof p["amount"] === "number" && Number.isInteger(p["amount"]) ? p["amount"] : null,
  };
}
