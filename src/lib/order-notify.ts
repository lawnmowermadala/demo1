import { kindForStatus, orderMessage, sendWhatsApp, type SendResult } from "@/lib/whatsapp";

export interface OrderToNotify {
  order_number: number;
  customer_name: string;
  phone: string;
  total: number;
  status: string;
}

/**
 * SERVER ONLY. Messages the customer about an order's current status and, for a paid order, alerts the delivery
 * person. Does nothing for statuses that send no message. Never throws.
 */
export async function notifyOrderStatus(order: OrderToNotify): Promise<SendResult> {
  const kind = kindForStatus(order.status);
  if (!kind) return { sent: false, reason: "no message for this status" };
  const o = {
    orderNumber: order.order_number,
    customerName: order.customer_name,
    total: Number(order.total),
  };

  const result = await sendWhatsApp(order.phone, orderMessage(kind, o));

  const driver = process.env["DELIVERY_NOTIFY_PHONE"]?.trim();
  if (kind === "paid" && driver) await sendWhatsApp(driver, orderMessage("driver_new_order", o));

  return result;
}
