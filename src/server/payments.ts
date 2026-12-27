import { ObjectId } from "mongodb";
import { C, withTxn } from "@/lib/db";
import { rupees } from "@/lib/money";
import { canMovePayment, isLapsedUpi, PAYMENT_LABEL } from "@/lib/order-rules";
import type { OrderDoc, PaymentStatus } from "@/lib/types";
import { addHours, AppError, audit, type Actor } from "./core";
import { reserveLines, StockError } from "./inventory";
import { confirmOrder, lapseIfDue, ledger } from "./orders";
import { loadSettings } from "./settings";

/** Conditional on the current payment status, so double clicks and races cannot double-apply. */
async function setPayment(o: OrderDoc, to: PaymentStatus, set: Record<string, unknown>, event: string, actor: Actor, s?: import("mongodb").ClientSession) {
  if (!canMovePayment(o.paymentStatus, to)) throw new AppError(`Payment cannot move from "${PAYMENT_LABEL[o.paymentStatus]}" to "${PAYMENT_LABEL[to]}".`);
  const now = new Date();
  const r = await C.orders.updateOne(
    // the pending refund too: a refund can grow while its status stays the same
    { _id: o._id, paymentStatus: o.paymentStatus, refundPendingPaise: o.refundPendingPaise },
    { $set: { paymentStatus: to, updatedAt: now, ...set }, $push: { timeline: { at: now, event, by: actor.name ?? actor.role } } },
    { session: s },
  );
  if (!r.modifiedCount) throw new AppError("This payment was just updated elsewhere. Refresh and try again.", "conflict");
}

const find = async (id: string, filter: Record<string, unknown> = {}) => {
  const o = ObjectId.isValid(id) ? await C.orders.findOne({ _id: new ObjectId(id), ...filter }) : null;
  if (!o) throw new AppError("Order not found.", "not_found");
  return o;
};

const utr = (raw?: string) => {
  const ref = (raw ?? "").replace(/\s/g, "").toUpperCase();
  if (ref && !/^[A-Z0-9]{6,35}$/.test(ref)) throw new AppError("Enter the UPI transaction ID / UTR exactly as shown in the UPI app.");
  return ref || undefined;
};

/** Customer says they paid. This never marks the order paid. The transaction ID helps but isn't needed: the amount is the order's own. */
export async function submitUpiReference(actor: Actor, id: string, i: { reference?: string; proofFileId?: string }) {
  const ref = utr(i.reference);
  await lapseIfDue(id);
  const o = await find(id, { userId: actor.id });
  if (o.paymentMethod !== "upi") throw new AppError("This order is not a UPI order.");
  const late = isLapsedUpi(o);
  if (o.status === "cancelled" && !late) throw new AppError("This order was cancelled. If you already paid, please raise a payment support request with your UTR.");
  if (o.paymentStatus === "verification_pending" && !i.proofFileId && (!ref || o.upi?.reference === ref)) return;
  if (!late && !["awaiting_payment", "verification_pending"].includes(o.paymentStatus)) throw new AppError("Payment details can't be changed now.");
  const settings = await loadSettings();
  const now = new Date();
  const hold = addHours(now, settings.delivery.verificationHoldHours);
  const set: Record<string, unknown> = {
    ...(ref ? { "upi.reference": ref } : {}),
    // adding a transaction ID later doesn't move the time they said they paid
    ...(o.paymentStatus === "verification_pending" ? {} : { "upi.submittedAt": now }),
    "upi.clarification": null,
    ...(i.proofFileId ? { "upi.proofFileId": new ObjectId(i.proofFileId) } : {}),
    ...(late ? { exception: `The payment window ended and the order was cancelled, but the customer says they paid ${rupees(o.pricing.totalPaise)}. Check the account.` } : {}),
  };
  // keep stock held while the shop verifies
  if (o.stock !== "reserved") set.reservationExpiresAt = null;
  else if (!o.reservationExpiresAt || o.reservationExpiresAt < hold) set.reservationExpiresAt = hold;
  const to = "verification_pending";
  if (o.paymentStatus === to) {
    await C.orders.updateOne({ _id: o._id, paymentStatus: to }, { $set: { ...set, updatedAt: now } });
  } else await setPayment(o, to, set, "Customer says they have paid — checking payment", actor);
  await ledger(o, { type: "upi_reference_submitted", amountPaise: o.pricing.totalPaise, method: "upi", reference: ref, by: actor.id, byRole: "customer" });
}

/** The money for a lapsed order turned up: put it back as placed and paid, holding its stock and coupon again. */
async function reopenPaid(actor: Actor, o: OrderDoc, set: Record<string, unknown>, verified: Parameters<typeof ledger>[1]) {
  const now = new Date();
  const hold = addHours(now, (await loadSettings()).delivery.verificationHoldHours);
  try {
    await withTxn(async (s) => {
      // the one way out of "cancelled", so it isn't in ORDER_FLOW where any caller could take it
      const r = await C.orders.updateOne(
        { _id: o._id, status: "cancelled", paymentStatus: o.paymentStatus },
        {
          $set: { ...set, status: "placed", paymentStatus: "paid", stock: "reserved", reservationExpiresAt: hold, exception: null, updatedAt: now },
          $unset: { cancelReason: "", cancelledBy: "" },
          $push: { timeline: { at: now, event: "Payment verified — order brought back", by: actor.name ?? actor.role } },
        },
        { session: s },
      );
      if (!r.modifiedCount) throw new AppError("This order was just updated elsewhere. Refresh and try again.", "conflict");
      await reserveLines(o.items, o._id, s);
      if (o.pricing.couponId) {
        const c = await C.couponRedemptions.updateOne({ orderId: o._id, status: "released" }, { $set: { status: "active" } }, { session: s });
        if (c.modifiedCount) await C.coupons.updateOne({ _id: o.pricing.couponId }, { $inc: { usedCount: 1 } }, { session: s });
      }
      await ledger(o, verified, s);
    });
  } catch (e) {
    if (e instanceof StockError) throw new AppError("Not enough stock is left to bring this order back. Record the payment and refund it instead, or add stock first.");
    throw e;
  }
}

/**
 * Admin confirms the money is actually in the bank/UPI account. For an order cancelled when its window ended,
 * `reopen` brings it back (stock permitting); without it the money is recorded and a refund opened.
 */
export async function verifyUpiPayment(actor: Actor, id: string, i: { amountPaise: number; note?: string; accept?: boolean; reference?: string; reopen?: boolean }) {
  await lapseIfDue(id);
  const o = await find(id);
  if (o.paymentMethod !== "upi") throw new AppError("Not a UPI order.");
  // someone who types the amount themselves may send the round total: that is still this order's money
  const full = o.pricing.totalPaise + (o.pricing.roundOffPaise ?? 0);
  if (i.amountPaise < o.pricing.totalPaise || i.amountPaise > full)
    throw new AppError(`The received amount must match the order: ${rupees(o.pricing.totalPaise)}. If it differs, ask the customer instead.`);
  if (o.status === "cancelled" && i.reopen && !isLapsedUpi(o)) throw new AppError("Only an order cancelled because its payment window ended can be brought back.");
  const reference = utr(i.reference) ?? o.upi?.reference;
  // one bank credit must not confirm two orders
  const reused = reference && (await C.paymentEvents.findOne({ type: "upi_verified", reference, orderId: { $ne: o._id } }));
  if (reused) throw new AppError(`UPI transaction ${reference} already confirmed order ${reused.orderNumber}. Ask the customer for the right transaction ID.`);
  const now = new Date();
  const set = {
    amountReceivedPaise: i.amountPaise,
    "upi.verifiedBy": actor.id,
    "upi.verifiedAt": now,
    ...(reference ? { "upi.reference": reference } : {}),
    ...(i.amountPaise > o.pricing.totalPaise ? { "pricing.totalPaise": i.amountPaise, "pricing.roundOffPaise": full - i.amountPaise } : {}), // the bill says what was paid
  };
  const verified = { type: "upi_verified", amountPaise: i.amountPaise, method: "upi", reference, note: i.note, by: actor.id, byRole: "admin" } as const;
  if (o.status === "cancelled" && i.reopen) await reopenPaid(actor, o, set, verified);
  else
    await withTxn(async (s) => {
      if (o.status === "cancelled") {
        // money arrived for an order that no longer exists: record it and open a refund
        if (!["void", "verification_pending", "awaiting_payment"].includes(o.paymentStatus)) throw new AppError("Payment already recorded.");
        const r = await C.orders.updateOne(
          { _id: o._id, paymentStatus: o.paymentStatus },
          { $set: { ...set, paymentStatus: "refund_pending", refundPendingPaise: i.amountPaise, exception: null }, $push: { timeline: { at: now, event: "Late payment received — refund opened", by: actor.name } } },
          { session: s },
        );
        if (!r.modifiedCount) throw new AppError("Payment already recorded.");
        await ledger(o, verified, s);
        await ledger(o, { type: "refund_initiated", amountPaise: i.amountPaise, by: actor.id, byRole: "admin", note: "Payment received after cancellation" }, s);
        return;
      }
      await setPayment(o, "paid", set, "Payment verified", actor, s);
      await ledger(o, verified, s);
    });
  await audit(actor, "payment.verify", "order", id, `UPI ${reference ?? "(no ref)"} ${rupees(i.amountPaise)}`);
  if (i.accept && (o.status === "placed" || i.reopen))
    await confirmOrder(actor, id).catch((e) => {
      throw e instanceof AppError ? new AppError(`The payment is recorded, but the order isn’t confirmed. ${e.message}`) : e;
    });
}

export async function requestClarification(actor: Actor, id: string, message: string) {
  if (!message.trim()) throw new AppError("Tell the customer what to check.");
  const o = await find(id);
  const settings = await loadSettings();
  const deadline = addHours(new Date(), settings.delivery.verificationHoldHours);
  await setPayment(
    o,
    "awaiting_payment",
    { "upi.clarification": message.slice(0, 300), paymentDeadline: deadline, reservationExpiresAt: deadline },
    "Payment clarification requested",
    actor,
  );
  await ledger(o, { type: "clarification_requested", amountPaise: 0, note: message, by: actor.id, byRole: "admin" });
  await audit(actor, "payment.clarify", "order", id, message);
}

/** Cancelled order whose pending verification turned out to be unpaid. */
export async function markNoPayment(actor: Actor, id: string, note: string) {
  const o = await find(id, { status: "cancelled" });
  await setPayment(o, "void", { exception: null }, "No payment received", actor);
  await ledger(o, { type: "payment_voided", amountPaise: 0, note, by: actor.id, byRole: "admin" });
  await audit(actor, "payment.void", "order", id, note);
}

/** Settlement: the partner handed over the COD money. Separate from the customer paying. */
export async function settleCod(actor: Actor, o: OrderDoc, note?: string, s?: import("mongodb").ClientSession) {
  const now = new Date();
  const r = await C.orders.updateOne(
    // handoverId as it was read: cash the partner has just put into a handover is settled by counting that
    { _id: o._id, "cod.reconciledAt": { $exists: false }, "cod.handoverId": o.cod!.handoverId ?? { $exists: false } },
    {
      $set: { "cod.reconciledBy": actor.id, "cod.reconciledAt": now, ...(o.paymentStatus === "collection_recorded" ? { paymentStatus: "paid" } : {}) },
      $push: { timeline: { at: now, event: "COD collection settled with the shop", by: actor.name } },
    },
    { session: s },
  );
  if (r.modifiedCount) await ledger(o, { type: "cod_reconciled", amountPaise: o.cod!.collectedPaise, method: o.cod!.method, note, by: actor.id, byRole: "admin" }, s);
  return r.modifiedCount;
}

/** Order by order, for UPI taken at the door and cash that wasn't handed over in the partner's app. */
export async function reconcileCod(actor: Actor, ids: string[], note?: string) {
  let n = 0;
  for (const id of ids) {
    const o = await find(id);
    if (!o.cod || o.cod.reconciledAt || o.cod.handoverId) continue;
    n += await settleCod(actor, o, note);
  }
  await audit(actor, "payment.reconcile", "order", ids.join(","), `${n} collection(s) settled`);
  return n;
}

export async function initiateRefund(actor: Actor, id: string, amountPaise: number, reason: string) {
  if (!reason.trim()) throw new AppError("A reason is required.");
  const o = await find(id);
  const refundable = o.amountReceivedPaise - o.refundedPaise - o.refundPendingPaise;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0 || amountPaise > refundable)
    throw new AppError(refundable > 0 ? `Refund must be between ₹0.01 and ${rupees(refundable)}.` : "There is nothing left to refund on this order.");
  await setPayment(o, "refund_pending", { refundPendingPaise: o.refundPendingPaise + amountPaise }, `Refund of ${rupees(amountPaise)} initiated`, actor);
  await ledger(o, { type: "refund_initiated", amountPaise, note: reason, by: actor.id, byRole: "admin" });
  await audit(actor, "refund.initiate", "order", id, `${rupees(amountPaise)}: ${reason}`);
}

/** `expectedPaise` is the amount the admin saw (and sent): it must still be what's pending. */
export async function completeRefund(actor: Actor, id: string, reference: string, expectedPaise?: number) {
  if (!reference.trim()) throw new AppError("Enter the refund transaction reference.");
  const o = await find(id, { paymentStatus: "refund_pending" });
  if (expectedPaise !== undefined && expectedPaise !== o.refundPendingPaise)
    throw new AppError(`The pending refund is now ${rupees(o.refundPendingPaise)}, not what this page showed. Reload and send the difference before confirming.`);
  const refunded = o.refundedPaise + o.refundPendingPaise;
  await setPayment(
    o,
    refunded >= o.amountReceivedPaise ? "refunded" : "partially_refunded",
    { refundedPaise: refunded, refundPendingPaise: 0 },
    `Refund of ${rupees(o.refundPendingPaise)} completed`,
    actor,
  );
  await ledger(o, { type: "refund_completed", amountPaise: o.refundPendingPaise, reference: reference.trim(), by: actor.id, byRole: "admin" });
  await audit(actor, "refund.complete", "order", id, reference);
}
