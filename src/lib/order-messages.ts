import { rupees } from "./money";
import type { OrderDoc } from "./types";

type Msg = { label: string; text: string };
/** "Mon, 28 Dec" */
export const day = (d: Date | string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(d));

/**
 * Notifications a customer gets on their phone. Each says something only while it is true of the order,
 * so an order that was accepted but turned out short of stock isn't announced as confirmed.
 */
const UPDATES = {
  placed: (o) =>
    o.status === "placed" &&
    (o.paymentMethod === "cod" || o.paymentStatus === "verification_pending") && {
      title: `We have your order ${o.number}`,
      body: o.paymentMethod === "cod" ? `We’ll tell you when it is confirmed. You pay ${rupees(o.pricing.totalPaise)} on delivery.` : "We’re checking your payment, and will tell you when the order is confirmed.",
    },
  confirmed: (o) =>
    o.status === "confirmed" && {
      title: `Order ${o.number} is confirmed`,
      body: `${o.paymentMethod === "upi" ? "We’ve received your payment. " : ""}${o.expectedBy ? `It will reach you by ${day(o.expectedBy)}.` : "We’re getting it ready."}`,
    },
  payment_query: (o) => o.paymentStatus === "awaiting_payment" && { title: `Please check the payment for order ${o.number}`, body: o.upi?.clarification ?? "We couldn’t find your payment yet." },
  change_proposed: (o) => o.substitution?.status === "pending" && { title: `Can we change order ${o.number}?`, body: o.substitution.note || "Something you ordered isn’t available. Please approve or decline our suggestion." },
  out_for_delivery: (o) => {
    const cash = o.paymentStatus === "cod_due" ? ` Please keep ${rupees(o.pricing.totalPaise)} ready.` : "";
    return o.status === "out_for_delivery" && { title: `Order ${o.number} is out for delivery`, body: `${o.delivery.code ? `Give the code ${o.delivery.code} when you have your parcel.` : "It will reach you today."}${cash}` };
  },
  delivered: (o) => o.status === "delivered" && { title: `Order ${o.number} was delivered`, body: "Enjoy! Tap to rate your items or tell us if anything is wrong." },
  missed: (o) => o.status === "delivery_failed" && { title: `We couldn’t deliver order ${o.number}`, body: "We’ll contact you to fix a new time. You can also call or WhatsApp us." },
  rescheduled: (o) => o.status === "rescheduled" && !!o.delivery.rescheduledFor && { title: `New delivery day for order ${o.number}`, body: `We’ll bring it on ${day(o.delivery.rescheduledFor)}.` },
  cancelled: (o) => o.status === "cancelled" && { title: `Order ${o.number} was cancelled`, body: `${o.cancelReason ?? ""}${o.refundPendingPaise ? ` We’ll refund ${rupees(o.refundPendingPaise)}.` : ""}`.trim() },
  refunded: (o) => (o.paymentStatus === "refunded" || o.paymentStatus === "partially_refunded") && { title: `Refund sent for order ${o.number}`, body: `We’ve sent ${rupees(o.refundedPaise)} in all. It can take a little while to show in your account.` },
} satisfies Record<string, (o: OrderDoc) => false | { title: string; body: string }>;
export type OrderEvent = keyof typeof UPDATES;
export const orderUpdate = (event: OrderEvent, o: OrderDoc) => UPDATES[event](o) || null;

/**
 * Ready-to-send WhatsApp updates for an order, matching where it is right now. The shop sends
 * them from its own WhatsApp (click-to-chat), so nothing goes out automatically.
 */
export function orderUpdateMessages(
  o: Pick<OrderDoc, "number" | "status" | "paymentMethod" | "paymentStatus" | "amountReceivedPaise"> & {
    address: { name: string };
    pricing: { totalPaise: number };
    delivery?: { code?: string };
    substitution?: { status: string } | null;
    expectedBy?: Date | string | null;
  },
  shop: string,
  orderLink: string,
): Msg[] {
  const hi = `Hi ${o.address.name.trim().split(/\s+/)[0]}`;
  const ref = `${shop} order #${o.number}`;
  const due = o.pricing.totalPaise - o.amountReceivedPaise;
  const m: Msg[] = [];
  if (o.paymentMethod === "upi" && o.paymentStatus === "awaiting_payment" && o.status !== "cancelled")
    m.push({ label: "Payment reminder", text: `${hi}, your ${ref} (${rupees(o.pricing.totalPaise)}) is waiting for UPI payment. Please pay exactly this amount here: ${orderLink}` });
  if (o.substitution?.status === "pending")
    m.push({ label: "Change to approve", text: `${hi}, something in your ${ref} isn’t available. Please look at the change we suggest and approve or decline it here: ${orderLink}` });
  if (["confirmed", "packing", "ready_for_dispatch"].includes(o.status))
    m.push({ label: "Order confirmed", text: `${hi}, your ${ref} is confirmed${o.expectedBy ? ` and will reach you by ${day(o.expectedBy)}` : ""}. Track it here: ${orderLink}` });
  if (o.status === "out_for_delivery")
    m.push({ label: "Out for delivery", text: `${hi}, your ${ref} is out for delivery today.${o.delivery?.code ? ` Please give the code ${o.delivery.code} to our delivery partner when you have your parcel.` : ""}${o.paymentMethod === "cod" && due > 0 ? ` Please keep ${rupees(due)} ready.` : ""}` });
  if (o.status === "delivery_failed" || o.status === "rescheduled")
    m.push({ label: "Missed delivery", text: `${hi}, we couldn't deliver your ${ref}. Please reply with a time that suits you and we'll bring it over.` });
  if (o.status === "delivered") m.push({ label: "Thank you", text: `${hi}, thank you for ordering from ${shop}! Your order #${o.number} has been delivered. Order again any time: ${orderLink}` });
  m.push({ label: "General", text: `${hi}, this is ${shop} about your order #${o.number}.` });
  return m;
}
