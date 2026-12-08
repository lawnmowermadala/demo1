import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { adminClientFor } from "@/lib/admin-auth";
import { notifyOrderStatus } from "@/lib/order-notify";

const schema = z.object({
  accessToken: z.string().min(20).max(4000),
  orderId: z.string().uuid(),
});

/**
 * Admin only: after the owner changes an order's status, message the customer on WhatsApp about it.
 * The status is read from the database (not sent by the browser), so nobody can request a message the order
 * isn't actually at. Does nothing, and says why, while WhatsApp isn't set up.
 */
export const messageCustomerAboutOrder = createServerFn({ method: "POST" })
  .inputValidator((input: z.input<typeof schema>) => schema.parse(input))
  .handler(async ({ data }) => {
    const sb = await adminClientFor(data.accessToken);
    const { data: order, error } = await sb
      .from("orders")
      .select("order_number, customer_name, phone, total, status")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error || !order) throw new Error("Couldn't find that order.");
    return notifyOrderStatus({ ...order, total: Number(order.total) });
  });
