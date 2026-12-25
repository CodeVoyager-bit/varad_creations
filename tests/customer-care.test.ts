import { createECDH } from "node:crypto";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { orderUpdate } from "@/lib/order-messages";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import type { OrderDoc } from "@/lib/types";
import { placeOrder } from "@/server/orders";
import { pushBackInStock, pushDailySummary, pushOrderUpdate, pushSupportReply, savePushDevice } from "@/server/push";
import { createPhoneUser, deleteOwnAccount } from "@/server/users";
import { newVapidKeys } from "@/server/web-push";

const keys = newVapidKeys();
const browser = createECDH("prime256v1");
browser.generateKeys();
const device = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: Buffer.from("0123456789abcdef").toString("base64url") } });
let reached: string[] = [];
let refused: string[] = [];
let n = 0;

const customer = async (role: "customer" | "admin" = "customer") => {
  const u = await createPhoneUser({ name: "Asha Patil", phone: `98${String(++n).padStart(8, "0")}`, password: "right-password", role });
  await savePushDevice(u.id, device(u.id));
  return { id: u.id, role };
};
const order = async (userId: string, more: Partial<Record<keyof OrderDoc, unknown>> = {}) => {
  const _id = new ObjectId();
  const o = { _id, userId, idempotencyKey: `k${++n}`, number: `VC${n}`, items: [], status: "confirmed", paymentStatus: "cod_due", paymentMethod: "cod", pricing: { totalPaise: 30500 }, refundPendingPaise: 0, refundedPaise: 0, delivery: { attempts: [] }, createdAt: new Date(), ...more } as unknown as OrderDoc;
  await C.orders.insertOne(o);
  return o;
};
const pack = async (available: number) => {
  const productId = new ObjectId();
  await C.products.insertOne({ _id: productId, slug: `p${++n}`, name: "Ratlami Sev", status: "active", images: [] } as never);
  const _id = new ObjectId();
  await C.variants.insertOne({ _id, productId, sku: `S${n}`, label: "250 g", pricePaise: 8500, mrpPaise: 9000, available, reserved: 0, lowStockThreshold: 5, active: true } as never);
  return { _id, productId };
};

beforeAll(async () => {
  vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey);
  vi.stubGlobal("fetch", async (endpoint: string) => {
    const name = endpoint.split("/").at(-1)!;
    if (refused.includes(name)) return { ok: false, status: 503 };
    reached.push(name);
    return { ok: true, status: 201 };
  });
  await db.dropDatabase();
  await ensureIndexes();
});
beforeEach(async () => {
  reached = [];
  refused = [];
  for (const c of [C.users, C.pushDevices, C.orders, C.variants, C.batches, C.restockRequests, C.support]) await c.deleteMany({} as never);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await client.close();
});

describe("order updates", () => {
  it("go to the customer whose order it is, and only while they are true", async () => {
    const [a, b] = [await customer(), await customer("admin")];
    const o = await order(a.id);
    expect(await pushOrderUpdate("confirmed", o._id)).toBe(1);
    expect(reached).toEqual([a.id]);
    expect(await pushOrderUpdate("delivered", o._id)).toBe(0); // it isn't
    expect(await pushOrderUpdate("confirmed", "not an id")).toBe(0);
    expect(reached).not.toContain(b.id);
  });

  it("say what the customer needs to know", async () => {
    const o = (more: object) => ({ number: "VC1001", paymentMethod: "cod", paymentStatus: "cod_due", pricing: { totalPaise: 30500 }, delivery: { attempts: [] }, ...more }) as unknown as OrderDoc;
    expect(orderUpdate("out_for_delivery", o({ status: "out_for_delivery", delivery: { code: "4821" } }))!.body).toBe("Give the code 4821 when you have your parcel. Please keep ₹305 ready.");
    expect(orderUpdate("out_for_delivery", o({ status: "out_for_delivery", paymentStatus: "paid" }))!.body).toBe("It will reach you today.");
    expect(orderUpdate("cancelled", o({ status: "cancelled", cancelReason: "Out of stock.", refundPendingPaise: 30500 }))!.body).toBe("Out of stock. We’ll refund ₹305.");
    expect(orderUpdate("confirmed", o({ status: "confirmed", expectedBy: new Date("2026-12-30T10:00:00+05:30") }))!.body).toBe("It will reach you by Wed, 30 Dec.");
    // accepted, but short of stock: still "placed", so nothing is announced
    expect(orderUpdate("confirmed", o({ status: "placed" }))).toBeNull();
  });

  it("tell someone their request was answered", async () => {
    const a = await customer();
    const _id = new ObjectId();
    await C.support.insertOne({ _id, ticket: "VC-T00001", userId: a.id, topic: "other", message: "Hello?", status: "open", createdAt: new Date() } as never);
    expect(await pushSupportReply(_id.toHexString())).toBe(0);
    await C.support.updateOne({ _id }, { $set: { status: "resolved", resolution: "Yes, we do." } });
    expect(await pushSupportReply(_id.toHexString())).toBe(1);
  });
});

describe("back in stock", () => {
  it("tells people once and leaves those it couldn't reach on the shop's list", async () => {
    const [a, b, noPhone] = [await customer(), await customer(), await customer()];
    await C.pushDevices.deleteMany({ userId: noPhone.id });
    refused = [b.id];
    const [back, empty] = [await pack(4), await pack(0)];
    const want = (u: { id: string }, v: { _id: ObjectId; productId: ObjectId }) => C.restockRequests.insertOne({ variantId: v._id, productId: v.productId, userId: u.id, name: "Asha", phone: "+91", createdAt: new Date() } as never);
    await Promise.all([want(a, back), want(b, back), want(noPhone, back), want(a, empty)]);
    expect((await Promise.all([pushBackInStock(), pushBackInStock()])).reduce((x, y) => x + y)).toBe(1); // two stock changes at once
    expect(reached).toEqual([a.id]);
    const left = await C.restockRequests.find({ notifiedAt: { $exists: false } }).toArray();
    expect(left.map((r) => r.userId).sort()).toEqual([a.id, b.id, noPhone.id].sort());
    expect(left.find((r) => r.userId === a.id)!.variantId).toEqual(empty._id);
  });
});

describe("the morning summary", () => {
  it("goes to admins, and only when something needs them", async () => {
    const [boss, a] = [await customer("admin"), await customer()];
    await pack(50);
    expect(await pushDailySummary()).toBe(0);
    await pack(0);
    await order(a.id, { status: "placed" });
    expect(await pushDailySummary()).toBe(1);
    expect(reached).toEqual([boss.id]);
  });
});

describe("pausing the shop", () => {
  it("stops new orders with the shop's own words", async () => {
    const a = await customer();
    const address = { _id: new ObjectId(), userId: a.id, label: "Home", isDefault: true, name: "Asha", phone: "+919800000000", flat: "1", building: "B", street: "S", pincode: "411028", city: "Pune", createdAt: new Date() };
    await C.addresses.insertOne(address);
    const place = () => placeOrder({ id: a.id, name: "Asha" }, { idempotencyKey: `pause-${++n}`, items: [], addressId: address._id.toHexString(), paymentMethod: "cod", expectedTotalPaise: 0 });
    await C.settings.replaceOne({ _id: "business" }, { ...DEFAULT_SETTINGS, paused: true, pauseMessage: "Back on Monday." }, { upsert: true });
    await expect(place()).rejects.toThrow("Back on Monday.");
    await C.settings.updateOne({ _id: "business" }, { $set: { pauseMessage: "" } });
    await expect(place()).rejects.toThrow(/not taking new orders/);
    await C.settings.updateOne({ _id: "business" }, { $set: { paused: false } });
    await expect(place()).rejects.toThrow("Your cart is empty.");
  });
});

describe("deleting an account", () => {
  it("needs the password and finished orders, then removes the person but keeps their orders", async () => {
    const [a, other] = [await customer(), await customer()];
    await expect(deleteOwnAccount(await customer("admin"), "right-password")).rejects.toThrow(/staff account/);
    await expect(deleteOwnAccount(a, "wrong-password")).rejects.toThrow(/password/);
    const o = await order(a.id);
    await expect(deleteOwnAccount(a, "right-password")).rejects.toThrow(`Order ${o.number} isn’t finished`);
    await C.orders.updateOne({ _id: o._id }, { $set: { status: "cancelled", paymentStatus: "refund_pending" } });
    await expect(deleteOwnAccount(a, "right-password")).rejects.toThrow(/isn’t finished/);
    await C.orders.updateOne({ _id: o._id }, { $set: { paymentStatus: "refunded" } });

    const ticket = (more: object) => C.support.insertOne({ _id: new ObjectId(), ticket: `T${++n}`, userId: a.id, topic: "other", message: "x", status: "open", createdAt: new Date(), ...more } as never);
    await ticket({ orderId: undefined, orderNumber: undefined });
    await ticket({ orderId: o._id, orderNumber: o.number });
    await db.collection("session").insertOne({ userId: new ObjectId(a.id), token: "t" });
    await C.reviews.insertOne({ productId: new ObjectId(), userId: a.id, orderId: o._id, name: "Asha P.", rating: 5, status: "approved", createdAt: new Date() } as never);
    await deleteOwnAccount(a, "right-password");

    const id = new ObjectId(a.id);
    expect(await C.users.findOne({ _id: id })).toBeNull();
    for (const name of ["account", "session"]) expect(await db.collection(name).countDocuments({ userId: { $in: [id, a.id] } }), name).toBe(0);
    expect(await C.pushDevices.countDocuments({ userId: a.id })).toBe(0);
    expect((await C.support.find({ userId: a.id }).toArray()).map((t) => t.orderNumber)).toEqual([o.number]);
    expect((await C.reviews.findOne({ userId: a.id }))!.name).toBe("Customer");
    expect(await C.orders.countDocuments({ userId: a.id })).toBe(1);
    expect(await C.users.countDocuments({ _id: new ObjectId(other.id) })).toBe(1);
  });
});
