/**
 * WhatsApp Cloud API messages (server side).
 *
 * Nothing is sent until the first two settings exist (Vercel > Settings > Environment Variables):
 *   WHATSAPP_ACCESS_TOKEN            permanent System User token from Meta (Secret)
 *   WHATSAPP_PHONE_NUMBER_ID         the sending number's ID from Meta
 *   WHATSAPP_WEBHOOK_VERIFY_TOKEN    any random text you invent; also typed into Meta's webhook page (Secret)
 *   FACEBOOK_APP_SECRET              the Meta app's secret, used to check incoming webhooks are from Meta (Secret)
 *   DELIVERY_NOTIFY_PHONE            optional: the delivery person's WhatsApp number
 *   WHATSAPP_USE_TEMPLATES           set to true once your message templates are approved (see below)
 *   WHATSAPP_TEMPLATE_LANG           optional, default en
 *
 * WhatsApp only allows free-form text to people who messaged the shop in the last 24 hours. Messages the shop
 * starts (payment received, on its way...) need approved templates, so set WHATSAPP_USE_TEMPLATES=true after
 * creating the templates listed in `ORDER_TEMPLATES` in Meta's WhatsApp Manager.
 */
export type OrderMessageKind = "paid" | "processing" | "shipped" | "delivered" | "driver_new_order";

export interface OrderForMessage {
  orderNumber: number;
  customerName: string;
  total: number;
}

export interface WhatsAppMessage {
  text: string;
  template: { name: string; params: string[] };
}

/** Which order status sends the customer a message. Awaiting payment and cancelled send nothing. */
export const kindForStatus = (
  status: string,
): Exclude<OrderMessageKind, "driver_new_order"> | null =>
  status === "paid" || status === "processing" || status === "shipped" || status === "delivered"
    ? status
    : null;

const rand = (n: number) => `R${Number(n).toFixed(2)}`;

/** The wording for each message, and the matching template name and its {{1}} {{2}} {{3}} values. */
export function orderMessage(kind: OrderMessageKind, o: OrderForMessage): WhatsAppMessage {
  const n = String(o.orderNumber);
  const name = o.customerName.trim().split(/\s+/)[0] || "there";
  switch (kind) {
    case "paid":
      return {
        text: `Hi ${name}, we received your payment for order #${n} (${rand(o.total)}). We are preparing it for delivery. Thank you! - Tsholo Couture`,
        template: { name: "tsholo_order_paid", params: [name, n, rand(o.total)] },
      };
    case "processing":
      return {
        text: `Hi ${name}, order #${n} is being prepared. - Tsholo Couture`,
        template: { name: "tsholo_order_processing", params: [name, n] },
      };
    case "shipped":
      return {
        text: `Hi ${name}, order #${n} is on its way! - Tsholo Couture`,
        template: { name: "tsholo_order_shipped", params: [name, n] },
      };
    case "delivered":
      return {
        text: `Hi ${name}, order #${n} has been delivered. Thank you for shopping with Tsholo Couture!`,
        template: { name: "tsholo_order_delivered", params: [name, n] },
      };
    case "driver_new_order":
      return {
        text: `New paid order #${n} - ${o.customerName.trim()} - ${rand(o.total)}`,
        template: {
          name: "tsholo_driver_order",
          params: [n, o.customerName.trim(), rand(o.total)],
        },
      };
  }
}

/**
 * Templates to create in Meta WhatsApp Manager (category Utility, language English). Body text, with the
 * placeholders in order:
 *   tsholo_order_paid       Hi {{1}}, we received your payment for order #{{2}} ({{3}}). We are preparing it for delivery. Thank you! - Tsholo Couture
 *   tsholo_order_processing Hi {{1}}, order #{{2}} is being prepared. - Tsholo Couture
 *   tsholo_order_shipped    Hi {{1}}, order #{{2}} is on its way! - Tsholo Couture
 *   tsholo_order_delivered  Hi {{1}}, order #{{2}} has been delivered. Thank you for shopping with Tsholo Couture!
 *   tsholo_driver_order     New paid order #{{1}} - {{2}} - {{3}}
 */
export const ORDER_TEMPLATES = [
  "tsholo_order_paid",
  "tsholo_order_processing",
  "tsholo_order_shipped",
  "tsholo_order_delivered",
  "tsholo_driver_order",
] as const;

/** Turns a number typed by a shopper into WhatsApp's format (country code, digits only). South African by default. */
export function toWhatsAppNumber(input: string): string | null {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "27" + d.slice(1);
  else if (d.length === 9) d = "27" + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export interface SendResult {
  sent: boolean;
  /** Why nothing was sent: "not configured", "bad number", or what WhatsApp answered. */
  reason?: string;
}

/** Sends one message. Never throws, so a WhatsApp problem can't break an order or a payment. */
export async function sendWhatsApp(
  to: string,
  msg: WhatsAppMessage,
  env: Record<string, string | undefined> = process.env,
): Promise<SendResult> {
  const phoneId = env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();
  const token = env["WHATSAPP_ACCESS_TOKEN"]?.trim();
  if (!phoneId || !token) return { sent: false, reason: "not configured" };
  const number = toWhatsAppNumber(to);
  if (!number) return { sent: false, reason: "bad number" };

  const useTemplates = env["WHATSAPP_USE_TEMPLATES"]?.trim().toLowerCase() === "true";
  const body = useTemplates
    ? {
        messaging_product: "whatsapp",
        to: number,
        type: "template",
        template: {
          name: msg.template.name,
          language: { code: env["WHATSAPP_TEMPLATE_LANG"]?.trim() || "en" },
          components: [
            {
              type: "body",
              parameters: msg.template.params.map((text) => ({ type: "text", text })),
            },
          ],
        },
      }
    : { messaging_product: "whatsapp", to: number, type: "text", text: { body: msg.text } };

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!res.ok) {
      console.error("WhatsApp send failed", res.status, await res.text().catch(() => ""));
      return { sent: false, reason: `WhatsApp answered ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error("WhatsApp send failed", err);
    return { sent: false, reason: "couldn't reach WhatsApp" };
  }
}

const hexToBytes = (hex: string): Uint8Array<ArrayBuffer> | null =>
  /^[0-9a-f]+$/i.test(hex) && hex.length % 2 === 0
    ? Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16))
    : null;

/** Checks that an incoming webhook was signed by Meta (`X-Hub-Signature-256: sha256=<hex>` over the raw body). */
export async function verifyMetaSignature(
  appSecret: string,
  rawBody: string,
  header: string | null,
): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const sig = hexToBytes(header.slice(7));
  if (!sig) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(rawBody));
}
