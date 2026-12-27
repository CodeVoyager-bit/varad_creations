import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { orderUpdate, type OrderEvent } from "@/lib/order-messages";
import { siteUrl } from "@/lib/site";
import { AppError } from "./core";
import { WAITING_FOR_SHOP } from "./orders";
import { isBrowserKey, isPushEndpoint, sendWebPush, type VapidKeys } from "./web-push";

/**
 * Notifications on phones and computers, even when the site is closed: customers hear about their own
 * orders, admins about new ones. Off until the VAPID keys are set. A device keeps getting them after its
 * session ends; they stop when it is turned off or signed out there, the
 * password is reset, or, for the shop's messages, the person is no longer an admin. So what the admins
 * get carries only the order number, amount and pincode.
 */
const MAX_DEVICES = 8; // per person; the ones not used for longest go first

function vapid(): VapidKeys | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  // push services want a way to reach the sender: the shop's address (they refuse localhost)
  return publicKey && privateKey ? { publicKey, privateKey, subject: siteUrl.startsWith("https://") ? siteUrl : "mailto:push@example.com" } : null;
}
/** What browsers subscribe with, or null while push is off. */
export const pushPublicKey = () => vapid()?.publicKey ?? null;

const subscription = z.object({
  endpoint: z.string().refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().max(200).refine(isBrowserKey), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
});

/** Remembers this browser for this person; one that belonged to someone else changes hands. */
export async function savePushDevice(userId: string, input: unknown) {
  const d = subscription.safeParse(input);
  if (!d.success || !vapid()) throw new AppError("This browser can’t receive notifications from the shop. Try Chrome.");
  const { endpoint, keys } = d.data;
  await C.pushDevices.updateOne({ endpoint }, { $set: { userId, ...keys, updatedAt: new Date() } }, { upsert: true });
  const extra = await C.pushDevices.find({ userId }, { projection: { _id: 1 } }).sort({ updatedAt: -1 }).skip(MAX_DEVICES).toArray();
  if (extra.length) await C.pushDevices.deleteMany({ _id: { $in: extra.map((x) => x._id) } });
}

type Message = { title: string; body: string; href: string; tag: string };

type Devices = Filter<{ userId: string; endpoint: string }>;

/** The devices of people who are admins right now. */
async function admins(): Promise<Devices> {
  const list = await C.users.find({ role: "admin", disabled: { $ne: true } }, { projection: { _id: 1 } }).toArray();
  return { userId: { $in: list.map((a) => a._id.toHexString()) } };
}

/** Returns how many push services accepted it. */
async function send(message: Message, to: Devices) {
  const keys = vapid();
  if (!keys) return 0;
  const devices = await C.pushDevices.find(to as Filter<{ endpoint: string }>).toArray();
  const sent = await Promise.all(
    devices.map(async (d) => {
      try {
        const r = await sendWebPush(d, message, keys, { ttlSeconds: 24 * 3600, urgency: "high" });
        if (r.gone) await C.pushDevices.deleteOne({ _id: d._id }); // turned off or signed out in that browser
        else if (!r.ok) console.warn(`[push] ${new URL(d.endpoint).hostname} answered ${r.status}`);
        return r.ok;
      } catch (e) {
        console.warn(`[push] ${new URL(d.endpoint).hostname}: ${(e as Error).message}`);
        return false;
      }
    }),
  );
  return sent.filter(Boolean).length;
}

/** For after(): does nothing while push is off, and never throws, so a notification can't spoil what it is about. */
async function quietly(fn: () => Promise<number>) {
  if (!vapid()) return 0;
  try {
    return await fn();
  } catch (e) {
    console.error("[push]", (e as Error).message);
    return 0;
  }
}

/** Tells the admins about an order once they can act on it. */
export const pushNewOrder = (orderId: string) =>
  quietly(async () => {
    const o = await C.orders.findOne({ _id: new ObjectId(orderId), ...WAITING_FOR_SHOP }, { projection: { number: 1, paymentMethod: 1, "pricing.totalPaise": 1, "address.pincode": 1 } });
    if (!o) return 0; // e.g. a UPI order nobody has paid for yet
    return send(
      {
        title: `New order ${o.number} · ${rupees(o.pricing.totalPaise)}`,
        body: `${o.paymentMethod === "cod" ? "Cash on delivery" : "UPI payment to check"} · ${o.address.pincode}`,
        href: `/admin/orders/${orderId}`,
        tag: `order-${orderId}`, // told twice about one order, a device shows it once
      },
      await admins(),
    );
  });

/** Tells the admins that a temporary partner's delivery has moved to someone else. */
export const pushPassedOn = (batchId: ObjectId) =>
  quietly(async () => {
    const b = await C.deliveryBatches.findOne({ _id: batchId });
    return b ? send({ title: `${b.partnerName} now has ${b.code}`, body: `They took it over from ${b.passedOn?.at(-1)?.name}.`, href: `/admin/delivery/${batchId}`, tag: `batch-${batchId}` }, await admins()) : 0;
  });

/** Tells customers what just happened to their orders. */
export const pushOrderUpdate = (event: OrderEvent, ...orderIds: (string | ObjectId)[]) =>
  quietly(async () => {
    const orders = await C.orders.find({ _id: { $in: orderIds.map((id) => new ObjectId(id)) } }).toArray();
    const sent = await Promise.all(
      orders.map((o) => {
        const m = orderUpdate(event, o);
        return m ? send({ ...m, href: `/orders/${o._id}`, tag: `my-order-${o._id}` }, { userId: o.userId }) : 0;
      }),
    );
    return sent.reduce((a: number, n) => a + n, 0);
  });

export const pushSupportReply = (ticketId: string) =>
  quietly(async () => {
    const t = await C.support.findOne({ _id: new ObjectId(ticketId), status: "resolved" });
    return t ? send({ title: `We’ve answered your request ${t.ticket}`, body: (t.resolution ?? "").slice(0, 150), href: t.orderId ? `/orders/${t.orderId}` : "/account/help", tag: `ticket-${ticketId}` }, { userId: t.userId }) : 0;
  });

/**
 * Tells waiting customers that a pack is back, and takes those it reached off the shop's list. People
 * without notifications stay on it, to be told on WhatsApp.
 */
export const pushBackInStock = () =>
  quietly(async () => {
    const open = await C.restockRequests.find({ notifiedAt: { $exists: false } }).toArray();
    if (!open.length) return 0;
    const [variants, reachable] = await Promise.all([
      C.variants.find({ _id: { $in: open.map((r) => r.variantId) }, active: true, available: { $gt: 0 } }).toArray(),
      C.pushDevices.distinct("userId", { userId: { $in: open.map((r) => r.userId) } }),
    ]);
    const products = await C.products.find({ _id: { $in: variants.map((v) => v.productId) }, status: "active" }, { projection: { name: 1, slug: 1 } }).toArray();
    let told = 0;
    for (const r of open) {
      const v = variants.find((x) => x._id.equals(r.variantId));
      const p = v && products.find((x) => x._id.equals(v.productId));
      if (!v || !p || !reachable.includes(r.userId)) continue;
      const mine = await C.restockRequests.updateOne({ _id: r._id, notifiedAt: { $exists: false } }, { $set: { notifiedAt: new Date() } });
      if (!mine.modifiedCount) continue; // told by another stock change a moment ago
      const sent = await send({ title: `${p.name} is back in stock`, body: `${v.label} for ${rupees(v.pricePaise)}. You asked us to tell you.`, href: `/p/${p.slug}`, tag: `stock-${v._id}` }, { userId: r.userId });
      if (sent) told++;
      else await C.restockRequests.updateOne({ _id: r._id }, { $unset: { notifiedAt: "" } });
    }
    return told;
  });

/** Once a day, in the morning: what needs the shop today. Nothing is sent when nothing does. */
export const pushDailySummary = (now = new Date()) =>
  quietly(async () => {
    const [waiting, late, low, out, expiring] = await Promise.all([
      C.orders.countDocuments(WAITING_FOR_SHOP),
      C.orders.countDocuments({ status: { $nin: ["delivered", "cancelled"] }, expectedBy: { $lt: now } }),
      C.variants.countDocuments({ active: true, available: { $gt: 0 }, $expr: { $lte: ["$available", "$lowStockThreshold"] } }),
      C.variants.countDocuments({ active: true, available: { $lte: 0 } }),
      C.batches.countDocuments({ status: "sellable", qty: { $gt: 0 }, expiryDate: { $lt: new Date(now.getTime() + 15 * 86400_000) } }),
    ]);
    const lines = [
      waiting && `${waiting} order${waiting === 1 ? "" : "s"} waiting for you`,
      late && `${late} past the promised time`,
      out && `${out} pack${out === 1 ? "" : "s"} sold out`,
      low && `${low} running low`,
      expiring && `${expiring} batch${expiring === 1 ? "" : "es"} expiring within 15 days`,
    ].filter(Boolean);
    return lines.length ? send({ title: "Your shop today", body: lines.join(" · "), href: "/admin", tag: "daily" }, await admins()) : 0;
  });

export async function pushTest(userId: string, endpoint: string, admin: boolean) {
  const body = admin ? "New orders will show up like this, even when Admin is closed." : "We’ll tell you here when your order is confirmed, on its way and delivered.";
  const sent = await send({ title: "Notifications are on", body, href: admin ? "/admin" : "/orders", tag: "test" }, { userId, endpoint });
  if (!sent) throw new AppError("The test couldn’t be delivered. Turn notifications off and on again on this device.");
}
