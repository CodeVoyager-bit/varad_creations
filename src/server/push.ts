import { ObjectId } from "mongodb";
import { z } from "zod";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { siteUrl } from "@/lib/site";
import { AppError } from "./core";
import { WAITING_FOR_SHOP } from "./orders";
import { isBrowserKey, isPushEndpoint, sendWebPush, type VapidKeys } from "./web-push";

/**
 * New orders on the admins' phones and computers, even when Admin is closed. Off until the VAPID keys
 * are set. A device keeps getting them after its 12-hour admin session ends (that is the point); they
 * stop when it is turned off or signed out there, the password is reset, or the person is no longer an
 * admin. So a message carries only the order number, amount and pincode.
 */
const MAX_DEVICES = 8; // per admin; the ones not used for longest go first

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

/** Remembers this browser for this admin; one that belonged to another admin changes hands. */
export async function savePushDevice(userId: string, input: unknown) {
  const d = subscription.safeParse(input);
  if (!d.success || !vapid()) throw new AppError("This browser can’t receive notifications from the shop. Try Chrome.");
  const { endpoint, keys } = d.data;
  await C.pushDevices.updateOne({ endpoint }, { $set: { userId, ...keys, updatedAt: new Date() } }, { upsert: true });
  const extra = await C.pushDevices.find({ userId }, { projection: { _id: 1 } }).sort({ updatedAt: -1 }).skip(MAX_DEVICES).toArray();
  if (extra.length) await C.pushDevices.deleteMany({ _id: { $in: extra.map((x) => x._id) } });
}

type Message = { title: string; body: string; href: string; tag: string };

/** Sends to the devices of people who are admins right now. Returns how many push services accepted it. */
async function send(message: Message, only: { userId?: string; endpoint?: string } = {}) {
  const keys = vapid();
  if (!keys) return 0;
  const admins = await C.users.find({ role: "admin", disabled: { $ne: true } }, { projection: { _id: 1 } }).toArray();
  const ids = admins.map((a) => a._id.toHexString()).filter((id) => !only.userId || id === only.userId);
  const devices = await C.pushDevices.find({ userId: { $in: ids }, ...(only.endpoint ? { endpoint: only.endpoint } : {}) }).toArray();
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

/** Call inside after(): tells the admins about an order once they can act on it. Never throws, so it can't spoil an order. */
export async function pushNewOrder(orderId: string) {
  try {
    if (!vapid()) return 0;
    const o = await C.orders.findOne({ _id: new ObjectId(orderId), ...WAITING_FOR_SHOP }, { projection: { number: 1, paymentMethod: 1, "pricing.totalPaise": 1, "address.pincode": 1 } });
    if (!o) return 0; // e.g. a UPI order nobody has paid for yet
    return await send({
      title: `New order ${o.number} · ${rupees(o.pricing.totalPaise)}`,
      body: `${o.paymentMethod === "cod" ? "Cash on delivery" : "UPI payment to check"} · ${o.address.pincode}`,
      href: `/admin/orders/${orderId}`,
      tag: `order-${orderId}`, // told twice about one order, a device shows it once
    });
  } catch (e) {
    console.error("[push]", (e as Error).message);
    return 0;
  }
}

export async function pushTest(userId: string, endpoint: string) {
  const sent = await send({ title: "New-order notifications are on", body: "Orders will show up like this, even when Admin is closed.", href: "/admin", tag: "test" }, { userId, endpoint });
  if (!sent) throw new AppError("The test couldn’t be delivered. Turn notifications off and on again on this device.");
}
