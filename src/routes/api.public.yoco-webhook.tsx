import { createFileRoute } from "@tanstack/react-router";

import { notifyOrderStatus } from "@/lib/order-notify";
import { serviceClient } from "@/lib/service-client";
import {
  getYocoCheckoutOrderNumber,
  parsePaymentSucceeded,
  toCents,
  verifyYocoSignature,
  yocoSecretFromEnv,
} from "@/lib/yoco";

const reply = (status: number, message: string) => new Response(message, { status });

/**
 * Yoco tells us here when a customer has paid. Order of checks: the request must be signed by Yoco, the event
 * must be a successful payment, the order must exist and the amount paid must match the order total. Only
 * then is the order moved from "awaiting payment" to "paid" (once; repeats are ignored).
 *
 * Status codes: 200 = handled or nothing more to do (Yoco stops retrying), 401 = not from Yoco,
 * 5xx = our side isn't ready (Yoco retries later and the failure shows in the Yoco dashboard).
 */
export const Route = createFileRoute("/api/public/yoco-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const webhookSecret = process.env["YOCO_WEBHOOK_SECRET"]?.trim();
        if (!webhookSecret) return reply(503, "Payments aren't set up yet");

        const body = await request.text();
        const valid = await verifyYocoSignature({
          secret: webhookSecret,
          id: request.headers.get("webhook-id"),
          timestamp: request.headers.get("webhook-timestamp"),
          signature: request.headers.get("webhook-signature"),
          body,
        });
        if (!valid) return reply(401, "Invalid signature");

        let event: unknown;
        try {
          event = JSON.parse(body);
        } catch {
          return reply(400, "Bad request");
        }
        const payment = parsePaymentSucceeded(event);
        if (!payment) return reply(200, "Ignored");

        const sb = serviceClient();
        if (!sb) {
          console.error("Yoco payment received but SUPABASE_SERVICE_ROLE_KEY is not set", payment);
          return reply(503, "Orders can't be updated yet");
        }

        // Our order number normally comes back in the event; if it doesn't, ask Yoco which checkout this was.
        let orderNumber = payment.orderNumber;
        const secret = yocoSecretFromEnv(process.env);
        if (orderNumber === null && payment.checkoutId && secret) {
          orderNumber = await getYocoCheckoutOrderNumber(secret, payment.checkoutId);
        }
        if (orderNumber === null) {
          console.error(
            "PAID BUT UNMATCHED: Yoco payment can't be matched to an order. Mark it paid by hand.",
            payment,
          );
          return reply(500, "Can't match this payment to an order");
        }

        const { data: order, error } = await sb
          .from("orders")
          .select("id, order_number, customer_name, phone, total, status")
          .eq("order_number", orderNumber)
          .maybeSingle();
        if (error) {
          console.error("Yoco webhook: couldn't read the order", error);
          return reply(500, "Try again");
        }
        if (!order) {
          console.error(
            `PAID BUT NO ORDER: Yoco payment for unknown order #${orderNumber}`,
            payment,
          );
          return reply(200, "Unknown order");
        }
        if (payment.amountCents !== toCents(Number(order.total))) {
          console.error(
            `PAYMENT AMOUNT MISMATCH: order #${orderNumber} is R${order.total} but Yoco took ${payment.amountCents} cents. Not marked paid.`,
          );
          return reply(200, "Amount mismatch");
        }

        // Only an order still awaiting payment moves to paid, and only once, even if Yoco repeats the event.
        const { data: moved, error: updateError } = await sb
          .from("orders")
          .update({ status: "paid" })
          .eq("id", order.id)
          .eq("status", "awaiting_payment")
          .select("id");
        if (updateError) {
          console.error("Yoco webhook: couldn't mark the order paid", updateError);
          return reply(500, "Try again");
        }
        if (!moved || moved.length === 0) {
          if (order.status !== "paid")
            console.error(
              `Order #${orderNumber} was paid but its status is "${order.status}". Check it.`,
            );
          return reply(200, "Already handled");
        }

        await notifyOrderStatus({ ...order, total: Number(order.total), status: "paid" });
        return reply(200, "OK");
      },
    },
  },
});
