import { ObjectId } from "mongodb";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { orderUpdate } from "@/lib/order-messages";
import { normalizePhone, type Actor } from "@/server/core";
import { readPrivateFile } from "@/server/storage";
import { buildQuote, cancelOrder, confirmOrder, decideSubstitution, markReady, placeOrder, processReservationExpiries, proposeSubstitution, startPacking } from "@/server/orders";
import { completeRefund, initiateRefund, reconcileCod, submitUpiReference, verifyUpiPayment } from "@/server/payments";
import { createBatch, currentInvite, markDelivered, openInvite, partnerOrder, partnerView, pickUpBatch, reissueInvite, resendDeliveryCode, sendDeliveryCodes } from "@/server/delivery";
import { partnerBatches } from "@/server/delivery-access";
import { receiveStock } from "@/server/inventory";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";

const admin: Actor = { id: "admin1", role: "admin", name: "Admin" };
let n = 0;

async function customer() {
  const id = new ObjectId();
  const addr = await C.addresses.insertOne({
    _id: new ObjectId(),
    userId: id.toHexString(),
    label: "Home",
    isDefault: true,
    name: "Test",
    phone: "+919800000000",
    flat: "1",
    building: "Sadhana Society",
    street: "Hadapsar",
    pincode: "411028",
    city: "Pune",
    createdAt: new Date(),
  });
  return { user: { id: id.toHexString(), name: "Customer " + ++n }, actor: { id: id.toHexString(), role: "customer", name: "Customer" } as Actor, addressId: addr.insertedId.toHexString() };
}

async function product(stock: number, pricePaise = 30000) {
  const now = new Date();
  const cat = await C.categories.insertOne({ _id: new ObjectId(), slug: "c" + ++n, name: "Namkeen", kind: "food", visible: true, sortOrder: 0, createdAt: now, updatedAt: now });
  const brand = await C.brands.insertOne({ _id: new ObjectId(), slug: "b" + ++n, name: "Brand", visible: true, sortOrder: 0, createdAt: now, updatedAt: now });
  const p = await C.products.insertOne({
    _id: new ObjectId(), slug: "p" + ++n, name: "Sev", brandId: brand.insertedId, categoryId: cat.insertedId, kind: "food", description: "",
    images: [], labelImages: [], status: "active", featured: false, bestseller: false, tags: [], attributes: [], searchText: "sev", createdAt: now, updatedAt: now,
  });
  const v = await C.variants.insertOne({
    _id: new ObjectId(), productId: p.insertedId, sku: "SKU" + ++n, label: "250 g", mrpPaise: pricePaise, pricePaise, available: 0, reserved: 0,
    lowStockThreshold: 5, active: true, sortOrder: 0, createdAt: now, updatedAt: now,
  });
  const variantId = v.insertedId.toHexString();
  if (stock) {
    // two batches; FEFO must pick the earlier expiry first
    await receiveStock(admin, { variantId, qty: Math.ceil(stock / 2), batchNo: "LATE", expiryDate: new Date(Date.now() + 90 * 86400_000) });
    if (stock > 1) await receiveStock(admin, { variantId, qty: Math.floor(stock / 2), batchNo: "EARLY", expiryDate: new Date(Date.now() + 30 * 86400_000) });
  }
  return variantId;
}

const variant = (id: string) => C.variants.findOne({ _id: new ObjectId(id) });
const order = (id: ObjectId | string) => C.orders.findOne({ _id: new ObjectId(id) });

async function place(c: Awaited<ReturnType<typeof customer>>, variantId: string, qty: number, extra: Partial<Parameters<typeof placeOrder>[1]> = {}) {
  const q = await buildQuote([{ variantId, qty }], { userId: c.user.id, couponCode: extra.couponCode });
  return placeOrder(c.user, {
    idempotencyKey: new ObjectId().toHexString(),
    items: [{ variantId, qty }],
    addressId: c.addressId,
    paymentMethod: "upi",
    expectedTotalPaise: q.quote.totalPaise,
    ...extra,
  });
}

beforeAll(async () => {
  await db.dropDatabase();
  await ensureIndexes();
});
beforeEach(() => C.settings.replaceOne({ _id: "business" }, { ...DEFAULT_SETTINGS, upi: { vpa: "test@invalid", payeeName: "Test" } }, { upsert: true }));
afterAll(() => client.close());

describe("checkout", () => {
  it("only one of two concurrent orders gets the last unit", async () => {
    const v = await product(1);
    const [a, b] = [await customer(), await customer()];
    const results = await Promise.allSettled([place(a, v, 1), place(b, v, 1)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const after = await variant(v);
    expect(after).toMatchObject({ available: 0, reserved: 1 });
  });

  it("duplicate submissions with one idempotency key create one order", async () => {
    const v = await product(10);
    const c = await customer();
    const q = await buildQuote([{ variantId: v, qty: 2 }]);
    const input = { idempotencyKey: "dup-key", items: [{ variantId: v, qty: 2 }], addressId: c.addressId, paymentMethod: "cod" as const, expectedTotalPaise: q.quote.totalPaise };
    const [x, y, z] = await Promise.all([placeOrder(c.user, input), placeOrder(c.user, input), placeOrder(c.user, input)]);
    expect(x._id.equals(y._id) && y._id.equals(z._id)).toBe(true);
    expect(await C.orders.countDocuments({ userId: c.user.id })).toBe(1);
    expect((await variant(v))!.reserved).toBe(2);
  });

  it("rejects a stale client total, unserviceable pincodes and unconfigured UPI", async () => {
    const v = await product(5);
    const c = await customer();
    await C.settings.updateOne({ _id: "business" }, { $set: { upi: {} } });
    await expect(place(c, v, 1)).rejects.toThrow(/UPI payment isn't available/);
    await C.settings.updateOne({ _id: "business" }, { $set: { upi: { vpa: "test@invalid", payeeName: "Test" } } });
    await expect(place(c, v, 1, { expectedTotalPaise: 1 })).rejects.toThrow(/Prices changed/);
    await C.addresses.updateOne({ _id: new ObjectId(c.addressId) }, { $set: { pincode: "110001" } });
    await expect(place(c, v, 1)).rejects.toThrow(/don't deliver/);
  });

  it("coupon total usage limit holds under concurrency", async () => {
    const v = await product(10, 70000);
    await C.coupons.insertOne({
      _id: new ObjectId(), code: "ONCE", type: "fixed", value: 10000, minSubtotalPaise: 0, usageLimit: 1, usedCount: 0, perCustomerLimit: null,
      eligibleProductIds: [], eligibleCategoryIds: [], eligibleBrandIds: [], firstOrderOnly: false, showOnStorefront: false, active: true, createdAt: new Date(), updatedAt: new Date(),
    });
    const [a, b] = [await customer(), await customer()];
    const r = await Promise.allSettled([place(a, v, 1, { couponCode: "ONCE" }), place(b, v, 1, { couponCode: "ONCE" })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await C.coupons.findOne({ code: "ONCE" }))!.usedCount).toBe(1);
    expect((await variant(v))!.reserved).toBe(1); // the failed order reserved nothing
  });
});

describe("UPI payments and reservations", () => {
  it("unpaid UPI order is cancelled when the window ends and stock returns", async () => {
    const v = await product(3);
    const c = await customer();
    const o = await place(c, v, 2);
    await C.orders.updateOne({ _id: o._id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    expect(await processReservationExpiries()).toBe(1);
    expect(await order(o._id)).toMatchObject({ status: "cancelled", paymentStatus: "void", stock: "released" });
    expect(await variant(v)).toMatchObject({ available: 3, reserved: 0 });
  });

  it("customer submission never marks paid; late verification rechecks stock", async () => {
    const v = await product(1);
    const [a, b] = [await customer(), await customer()];
    const o = await place(a, v, 1);
    await submitUpiReference(a.actor, o._id.toHexString(), { reference: "412345678901" });
    expect((await order(o._id))!.paymentStatus).toBe("verification_pending");

    // hold lapses before the shop verifies, and someone else buys the unit
    await C.orders.updateOne({ _id: o._id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    await processReservationExpiries();
    expect(await order(o._id)).toMatchObject({ status: "placed", stock: "released", paymentStatus: "verification_pending" });
    await place(b, v, 1, { paymentMethod: "cod" });

    await expect(verifyUpiPayment(admin, o._id.toHexString(), { amountPaise: o.pricing.totalPaise, accept: true })).rejects.toThrow(/Not enough stock/);
    const after = await order(o._id);
    expect(after).toMatchObject({ paymentStatus: "paid", status: "placed" });
    expect(after!.exception).toMatch(/no longer available/);
    expect(await C.paymentEvents.countDocuments({ orderId: o._id, type: "upi_verified", by: "admin1" })).toBe(1);
  });

  it("verify → confirm → admin cancel → refund; refund cannot complete twice", async () => {
    const v = await product(4);
    const c = await customer();
    const o = await place(c, v, 1);
    const id = o._id.toHexString();
    await expect(verifyUpiPayment(admin, id, { amountPaise: 1 })).rejects.toThrow(/must match/);
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    expect(await order(id)).toMatchObject({ status: "confirmed", stock: "allocated", paymentStatus: "paid" });
    await expect(verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise })).rejects.toThrow();
    await cancelOrder(admin, id, "Customer called to cancel");
    expect(await order(id)).toMatchObject({ status: "cancelled", paymentStatus: "refund_pending", refundPendingPaise: o.pricing.totalPaise });
    expect(await variant(v)).toMatchObject({ available: 4, reserved: 0 });
    await completeRefund(admin, id, "UTR998877");
    expect(await order(id)).toMatchObject({ paymentStatus: "refunded", refundedPaise: o.pricing.totalPaise });
    await expect(completeRefund(admin, id, "UTR998877")).rejects.toThrow();
  });
});

describe("cancellation and isolation", () => {
  it("customer can cancel before packing only, and only their own order", async () => {
    const v = await product(5);
    const [a, b] = [await customer(), await customer()];
    const o1 = await place(a, v, 1, { paymentMethod: "cod" });
    await expect(cancelOrder(b.actor, o1._id.toHexString(), "not mine")).rejects.toThrow(/not found/i);
    await expect(submitUpiReference(b.actor, o1._id.toHexString(), { reference: "123456789012" })).rejects.toThrow(/not found/i);
    await cancelOrder(a.actor, o1._id.toHexString(), "changed my mind");
    expect(await order(o1._id)).toMatchObject({ status: "cancelled", paymentStatus: "void" });

    const o2 = await place(a, v, 1, { paymentMethod: "cod" });
    await confirmOrder(admin, o2._id.toHexString());
    await startPacking(admin, o2._id.toHexString());
    await expect(cancelOrder(a.actor, o2._id.toHexString(), "too late")).rejects.toThrow(/support request/);
    expect(await variant(v)).toMatchObject({ available: 4, reserved: 1 });
  });
});

describe("COD, dispatch and delivery partners", () => {
  it("FEFO deduction once, collection separate from reconciliation, partner scope", async () => {
    const v = await product(4);
    const c = await customer();
    const o = await place(c, v, 3, { paymentMethod: "cod" });
    const other = await place(c, v, 1, { paymentMethod: "cod" });
    const id = o._id.toHexString();
    await confirmOrder(admin, id);
    await startPacking(admin, id);
    await markReady(admin, id);
    await expect(markReady(admin, id)).rejects.toThrow(); // no double deduction
    const ready = await order(id);
    expect(ready!.items[0].batches![0]).toMatchObject({ batchNo: "EARLY", qty: 2 });
    expect(await variant(v)).toMatchObject({ available: 0, reserved: 1 });

    const partner = await C.users.insertOne({ _id: new ObjectId(), name: "Ravi", email: "r@x.invalid", phoneNumber: "+919811111111", role: "delivery", partnerType: "permanent", createdAt: new Date() });
    const p = { id: partner.insertedId.toHexString(), role: "delivery", partnerType: "permanent", name: "Ravi" };
    const { batch } = await createBatch(admin, { orderIds: [id], partner: { type: "permanent", userId: p.id } });
    await expect(partnerOrder(p, other._id.toHexString())).rejects.toThrow(/not found/i);
    await pickUpBatch(p, batch._id.toHexString());
    const pa: Actor = { id: p.id, role: "delivery", name: "Ravi" };
    const { code } = (await order(id))!.delivery;
    const cash = { method: "cash" as const, amountPaise: o.pricing.totalPaise };
    expect(code).toMatch(/^[1-9]\d{5}$/); // MiniMoth only takes 6 digits
    expect(JSON.stringify(partnerView((await order(id))!))).not.toContain(code!); // the partner has to ask for it
    await expect(markDelivered(pa, p, id, { confirm: true, cod: cash })).rejects.toThrow(/6-digit code/);
    await expect(markDelivered(pa, p, id, { confirm: true, code: "0000", cod: cash })).rejects.toThrow(/doesn’t match/);
    await expect(markDelivered(pa, p, id, { confirm: true, withoutCode: true, note: " ", cod: cash })).rejects.toThrow(/who took the parcel/);
    await expect(markDelivered(pa, p, id, { confirm: true, code })).rejects.toThrow(/Record the cash/);
    await markDelivered(pa, p, id, { confirm: true, code, cod: cash });
    const done = await order(id);
    expect(done).toMatchObject({ status: "delivered", paymentStatus: "collection_recorded" });
    expect(done!.cod!.reconciledAt).toBeUndefined();
    expect((await C.deliveryBatches.findOne({ _id: batch._id }))!.status).toBe("completed");

    expect(await reconcileCod(admin, [id])).toBe(1);
    expect(await reconcileCod(admin, [id])).toBe(0);
    const settled = await order(id);
    expect(settled!.paymentStatus).toBe("paid");
    expect(settled!.cod!.reconciledBy).toBe("admin1");
  });

  it("a temporary link goes on working for its partner, and access ends with the batch", async () => {
    const v = await product(2);
    const c = await customer();
    const o = await place(c, v, 1, { paymentMethod: "cod" });
    const id = o._id.toHexString();
    await confirmOrder(admin, id);
    await startPacking(admin, id);
    await markReady(admin, id);
    const { token, batch } = await createBatch(admin, { orderIds: [id], partner: { type: "temporary", name: "Temp", phone: "9822222222", accessHours: 4 } });
    expect(token).toBeTruthy();
    expect(await C.invites.countDocuments({ tokenHash: token })).toBe(0); // only the hash is stored

    const tmp = await C.users.findOne({ phoneNumber: "+919822222222" });
    for (const phone of ["9822222222", "+91 98222 22222"]) expect(await openInvite(token!, { phone })).toMatchObject({ userId: tmp!._id.toHexString() });
    await expect(openInvite(token!, { phone: "12345" })).rejects.toThrow(/10-digit/);
    await expect(openInvite(`${token}x`, { phone: "9822222222" })).rejects.toThrow(/link has ended/);
    const u = { id: tmp!._id.toHexString(), role: "delivery", partnerType: "temporary", activeBatchId: tmp!.activeBatchId, accessExpiresAt: tmp!.accessExpiresAt, name: "Temp" };
    expect(await partnerBatches(u)).toHaveLength(1);
    expect(await partnerBatches({ ...u, accessExpiresAt: new Date(Date.now() - 1) })).toBeNull();

    await pickUpBatch(u, batch._id.toHexString());
    await markDelivered({ id: u.id, role: "delivery" }, u, id, { confirm: true, withoutCode: true, note: "Guard at the gate", cod: { method: "upi", amountPaise: o.pricing.totalPaise, reference: "UPI1" } });
    expect((await order(id))!.delivery).toMatchObject({ withoutCode: true, note: "Guard at the gate" });
    const fresh = await C.users.findOne({ _id: tmp!._id });
    expect(await partnerBatches({ ...u, activeBatchId: fresh!.activeBatchId, accessExpiresAt: fresh!.accessExpiresAt })).toBeNull();
    await expect(openInvite(token!, { phone: "9822222222" })).rejects.toThrow(/link has ended/);
  });

  it("sends the delivery code once per trip, and keeps a photo only of a real delivery", async () => {
    const sent: { phone: string; code: string }[] = [];
    let up = true;
    vi.stubEnv("MINIMOTH_HOOK_URL", "https://hook.invalid/x");
    vi.stubEnv("MINIMOTH_HOOK_TOKEN", "t");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      if (up) sent.push(JSON.parse(String(init.body)));
      return new Response(null, { status: up ? 200 : 500 });
    });
    try {
      const v = await product(9);
      const c = await customer();
      const id = (await place(c, v, 1, { paymentMethod: "cod" }))._id.toHexString();
      expect(orderUpdate("placed", (await order(id))!)?.title).toMatch(/We have your order/);
      await confirmOrder(admin, id);
      await startPacking(admin, id);
      await markReady(admin, id);
      const partner = { id: new ObjectId().toHexString(), role: "delivery", partnerType: "permanent", name: "Ravi" };
      await C.users.insertOne({ _id: new ObjectId(partner.id), name: "Ravi", email: "rv@x.invalid", phoneNumber: "+919844444441", role: "delivery", partnerType: "permanent", createdAt: new Date() });
      const { batch } = await createBatch(admin, { orderIds: [id], partner: { type: "permanent", userId: partner.id } });
      const ids = await pickUpBatch(partner, batch._id.toHexString());

      up = false; // MiniMoth is down: nobody is told it was sent
      await sendDeliveryCodes(ids);
      expect((await order(id))!.delivery.codeSentAt).toBeUndefined();
      up = true;
      await Promise.all([sendDeliveryCodes(ids), sendDeliveryCodes(ids)]); // a double tap on "picked up"
      const o = (await order(id))!;
      expect(sent).toEqual([{ phone: normalizePhone(o.address.phone), code: o.delivery.code }]);
      expect(partnerView(o)).toMatchObject({ codeLength: 6, codeSent: true });
      await resendDeliveryCode(partner, id);
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]); // the same code, not a new one
      await expect(resendDeliveryCode(partner, id)).rejects.toThrow(/Wait 10 minutes/);
      await expect(resendDeliveryCode({ ...partner, id: new ObjectId().toHexString() }, id)).rejects.toThrow(/not found/i);

      const files = db.collection("private_files.files");
      const photo = new File([new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a22" } }).withExif({ IFD0: { Copyright: "SECRETPLACE" } }).jpeg().toBuffer())], "a.jpg", { type: "image/jpeg" });
      const done = { confirm: true, photo, cod: { method: "upi" as const, amountPaise: o.pricing.totalPaise } };
      const me: Actor = { id: partner.id, role: "delivery", name: "Ravi" };
      await expect(markDelivered(me, partner, id, { ...done, code: "000000" })).rejects.toThrow(/doesn’t match/);
      expect(await files.countDocuments({ "metadata.orderId": id })).toBe(0);
      await expect(markDelivered(me, partner, id, { ...done, code: o.delivery.code, photo: new File(["<svg/>"], "a.svg") })).rejects.toThrow(/Only JPEG/);
      expect((await order(id))!.status).toBe("out_for_delivery");
      await markDelivered(me, partner, id, { ...done, code: o.delivery.code });
      const saved = await readPrivateFile(String((await order(id))!.delivery.photoFileId));
      expect(saved).toMatchObject({ ownerId: o.userId, kind: "delivery_photo", contentType: "image/webp" }); // the customer may open it
      expect(saved!.buf.toString("latin1")).not.toContain("SECRETPLACE");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("a temporary link sent on to someone else moves the delivery to their name", async () => {
    const v = await product(9);
    const c = await customer();
    const ids: string[] = [];
    for (let k = 0; k < 2; k++) {
      const id = (await place(c, v, 1, { paymentMethod: "cod" }))._id.toHexString();
      await confirmOrder(admin, id);
      await startPacking(admin, id);
      await markReady(admin, id);
      ids.push(id);
    }
    const { token, batch } = await createBatch(admin, { orderIds: ids, partner: { type: "temporary", name: "Ravi Kale", phone: "9833333331", accessHours: 4 } });
    const user = async (phone: string) => {
      const u = (await C.users.findOne({ phoneNumber: `+91${phone}` }))!;
      return { ...u, id: u._id.toHexString(), role: "delivery", name: u.name };
    };
    const saved = () => C.deliveryBatches.findOne({ _id: batch._id });

    // another number: asked for a name first, and nothing moves until it is given
    expect(await openInvite(token!, { phone: "9833333332" })).toEqual({ ask: "name", partner: "Ravi" });
    expect((await saved())!.partnerName).toBe("Ravi Kale");
    // never into someone's own account, nor one the shop has paused
    await C.users.insertOne({ _id: new ObjectId(), name: "Customer", email: "c@x.invalid", phoneNumber: "+919833333339", role: "customer", createdAt: new Date() });
    await expect(openInvite(token!, { phone: "9833333339", name: "X" })).rejects.toThrow(/already has an account/);
    await C.users.insertOne({ _id: new ObjectId(), name: "Paused", email: "p@x.invalid", phoneNumber: "+919833333338", role: "delivery", partnerType: "temporary", disabled: true, createdAt: new Date() });
    await expect(openInvite(token!, { phone: "9833333338", name: "X" })).rejects.toThrow(/paused/);

    // two people at the same moment: one gets it
    const both = await Promise.allSettled([openInvite(token!, { phone: "9833333332", name: "Sunil" }), openInvite(token!, { phone: "9833333333", name: "Amit" })]);
    expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const winner = (await saved())!;
    const phone = winner.partnerPhone.slice(3);
    expect(winner.passedOn).toMatchObject([{ name: "Ravi Kale", phone: "+919833333331" }]);
    for (const id of ids) expect((await order(id))!.delivery.partnerId).toBe(winner.partnerId);
    expect(await partnerBatches(await user("9833333331"))).toBeNull();
    await expect(openInvite(token!, { phone: "9833333331" })).rejects.toThrow(/is with/); // the first person still has the link

    // picked up: the forwarded link can't take the parcels away, a new one from the shop can
    const now = await user(phone);
    await pickUpBatch(now, batch._id.toHexString());
    await expect(openInvite(token!, { phone: "9833333334", name: "Late" })).rejects.toThrow(/already picked up/);
    const done = (await order(ids[0]))!;
    await markDelivered({ id: now.id, role: "delivery", name: now.name }, now, ids[0], { confirm: true, code: done.delivery.code, cod: { method: "cash", amountPaise: done.pricing.totalPaise } });
    const fresh = await reissueInvite(admin, batch._id.toHexString());
    await expect(openInvite(token!, { phone })).rejects.toThrow(/link has ended/);
    expect((await currentInvite(batch._id))!.token).toBe(fresh); // the shop can see the link again
    await openInvite(fresh, { phone: "9833333334", name: "Late" });
    const late = await user("9833333334");
    expect((await order(ids[0]))!.cod!.recordedBy).toBe(now.id); // the cash taken so far stays with who took it
    expect((await order(ids[1]))!.delivery.partnerId).toBe(late.id);
    expect(await partnerBatches(late)).toHaveLength(1);
  });
});

describe("bug bash regressions", () => {
  const paid = async (c: Awaited<ReturnType<typeof customer>>, v: string, qty: number, ref: string) => {
    const o = await place(c, v, qty);
    const id = o._id.toHexString();
    await submitUpiReference(c.actor, id, { reference: ref });
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise });
    return { o, id };
  };

  it("a substitution can't be approved after the order is cancelled (stock stays right)", async () => {
    const v = await product(10);
    const c = await customer();
    const { id } = await paid(c, v, 3, "SUBREF0001");
    await confirmOrder(admin, id);
    await proposeSubstitution(admin, id, [{ index: 0, qty: 1 }]);
    await cancelOrder(admin, id, "customer asked");
    expect((await order(id))!.substitution).toBeNull();
    await expect(decideSubstitution(c.actor, id, true)).rejects.toThrow();
    expect(await variant(v)).toMatchObject({ available: 10, reserved: 0 });
  });

  it("cancelling with a partial refund pending queues the rest of the money", async () => {
    const v = await product(10);
    const c = await customer();
    const { o, id } = await paid(c, v, 3, "PARTREF001");
    await confirmOrder(admin, id);
    await initiateRefund(admin, id, 10000, "damaged pack");
    await cancelOrder(admin, id, "out of area");
    expect((await order(id))!.refundPendingPaise).toBe(o.pricing.totalPaise);
    // the admin confirms exactly what they saw and sent
    await expect(completeRefund(admin, id, "R1", 10000)).rejects.toThrow(/pending refund is now/);
    await completeRefund(admin, id, "R1", o.pricing.totalPaise);
    expect((await order(id))!.paymentStatus).toBe("refunded");
  });

  it("one UPI transaction can't confirm two orders", async () => {
    const v = await product(10);
    const [a, b] = [await customer(), await customer()];
    await paid(a, v, 1, "SAMEUTR001");
    const second = await place(b, v, 1);
    await submitUpiReference(b.actor, second._id.toHexString(), { reference: "SAMEUTR001" });
    await expect(verifyUpiPayment(admin, second._id.toHexString(), { amountPaise: second.pricing.totalPaise })).rejects.toThrow(/already confirmed order/);
  });

  it("expired batches are never dispatched", async () => {
    const v = await product(4); // LATE and EARLY, 2 each
    const c = await customer();
    const { id } = await paid(c, v, 3, "EXPIRY0001");
    await confirmOrder(admin, id);
    await startPacking(admin, id);
    await C.batches.updateOne({ variantId: new ObjectId(v), batchNo: "EARLY" }, { $set: { expiryDate: new Date(Date.now() - 86400_000) } });
    // only 2 unexpired units for a 3-unit order: dispatch is blocked, nothing moves
    await expect(markReady(admin, id)).rejects.toThrow(/expired/i);
    expect((await C.batches.findOne({ variantId: new ObjectId(v), batchNo: "LATE" }))!.qty).toBe(2);
    await receiveStock(admin, { variantId: v, qty: 5, batchNo: "FRESH", expiryDate: new Date(Date.now() + 120 * 86400_000) });
    await markReady(admin, id);
    expect((await order(id))!.items[0].batches!.map((x) => x.batchNo)).not.toContain("EARLY");
  });

  it("cancelling a batch's last open stop ends the batch and frees the partner", async () => {
    const v = await product(4);
    const c = await customer();
    const o = await place(c, v, 1, { paymentMethod: "cod" });
    const id = o._id.toHexString();
    await confirmOrder(admin, id);
    await startPacking(admin, id);
    await markReady(admin, id);
    const { batch } = await createBatch(admin, { orderIds: [id], partner: { type: "temporary", name: "Temp Two", phone: "9833333333", accessHours: 4 } });
    await cancelOrder(admin, id, "customer cancelled");
    expect((await C.deliveryBatches.findOne({ _id: batch._id }))!.status).toBe("completed");
  });
});
