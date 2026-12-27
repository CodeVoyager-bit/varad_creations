import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { renderPolicy } from "@/lib/policy-render";
import type { Actor } from "@/server/core";
import { adjustStock, expireBatches, moveBatch, receiveStock } from "@/server/inventory";
import { buildQuote, cancelOrder, confirmOrder, decideSubstitution, markReady, placeOrder, proposeSubstitution, reorderItems, rescheduleOrder, startPacking, withdrawSubstitution } from "@/server/orders";
import { verifyUpiPayment } from "@/server/payments";
import { processImage, readPrivateFile, readPublicImage, savePrivateFile, savePublicImage, signFileUrl, verifyFileSig } from "@/server/storage";
import sharp from "sharp";
import { orderUpdateMessages } from "@/lib/order-messages";
import { markRestockNotified, requestRestock, restockWaitlist } from "@/server/restock";
import { moderateReview, publicName, submitReview } from "@/server/reviews";
import { addTeamMember, setTeamRole, setUserDisabled } from "@/server/team";
import { quickAddProduct } from "@/server/catalog-admin";
import { toCsv } from "@/server/reports";

const admin: Actor = { id: "admin1", role: "admin", name: "Admin" };
let n = 0;

async function setup(stock: number, price = 30000) {
  const now = new Date();
  const userId = new ObjectId().toHexString();
  const addr = await C.addresses.insertOne({ _id: new ObjectId(), userId, label: "Home", isDefault: true, name: "T", phone: "+919800000000", flat: "1", building: "B", street: "S", pincode: "411028", city: "Pune", createdAt: now });
  const cat = await C.categories.insertOne({ _id: new ObjectId(), slug: "mc" + ++n, name: "C", kind: "food", visible: true, sortOrder: 0, createdAt: now, updatedAt: now });
  const brand = await C.brands.insertOne({ _id: new ObjectId(), slug: "mb" + ++n, name: "B", visible: true, sortOrder: 0, createdAt: now, updatedAt: now });
  const p = await C.products.insertOne({ _id: new ObjectId(), slug: "mp" + ++n, name: "P", brandId: brand.insertedId, categoryId: cat.insertedId, kind: "food", description: "", images: [], labelImages: [], status: "active", featured: false, bestseller: false, tags: [], attributes: [], searchText: "p", createdAt: now, updatedAt: now });
  const mk = async (pricePaise: number) => {
    const v = await C.variants.insertOne({ _id: new ObjectId(), productId: p.insertedId, sku: "M" + ++n, label: "x", mrpPaise: pricePaise, pricePaise, available: 0, reserved: 0, lowStockThreshold: 1, active: true, sortOrder: 0, createdAt: now, updatedAt: now });
    await receiveStock(admin, { variantId: v.insertedId.toHexString(), qty: stock, batchNo: "B" + n, expiryDate: new Date(Date.now() + 60 * 86400_000) });
    return v.insertedId.toHexString();
  };
  return { user: { id: userId, name: "T" }, actor: { id: userId, role: "customer", name: "T" } as Actor, addressId: addr.insertedId.toHexString(), mk, price };
}

async function order(s: Awaited<ReturnType<typeof setup>>, items: { variantId: string; qty: number }[], extra: Record<string, unknown> = {}) {
  const q = await buildQuote(items, { userId: s.user.id, couponCode: extra.couponCode as string });
  return placeOrder(s.user, { idempotencyKey: new ObjectId().toHexString(), items, addressId: s.addressId, paymentMethod: "upi", expectedTotalPaise: q.quote.totalPaise, ...extra });
}

beforeAll(async () => {
  await db.dropDatabase();
  await ensureIndexes();
  await C.settings.insertOne({ ...DEFAULT_SETTINGS, upi: { vpa: "t@invalid", payeeName: "T" } });
});
afterAll(() => client.close());

describe("substitution", () => {
  it("needs customer approval; approval swaps stock and refunds the difference", async () => {
    const s = await setup(5);
    const big = await s.mk(40000);
    const small = await s.mk(25000);
    const o = await order(s, [{ variantId: big, qty: 2 }]); // ₹800, free delivery
    const id = o._id.toHexString();
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    await proposeSubstitution(admin, id, [{ index: 0, variantId: small, qty: 2 }], "500 g out, 2 × 250 g instead");
    // nothing changes until the customer decides
    expect((await C.orders.findOne({ _id: o._id }))!.items[0].variantId.toHexString()).toBe(big);
    await expect(decideSubstitution({ ...s.actor, id: "someone-else" }, id, true)).rejects.toThrow(/not found/i);
    await decideSubstitution(s.actor, id, true);
    const after = await C.orders.findOne({ _id: o._id });
    expect(after!.items[0].variantId.toHexString()).toBe(small);
    expect(after!.pricing.totalPaise).toBe(50000 - 1); // the free delivery it was ordered with stays, and so does the paisa this UPI order had off
    expect(after!.paymentStatus).toBe("refund_pending");
    expect(after!.refundPendingPaise).toBe(80000 - 50000);
    expect(await C.variants.findOne({ _id: new ObjectId(big) })).toMatchObject({ available: 5, reserved: 0 });
    expect(await C.variants.findOne({ _id: new ObjectId(small) })).toMatchObject({ available: 3, reserved: 2 });
  });

  it("an item the shop ran out of never makes the rest cost more: no new delivery fee, and the coupon stays", async () => {
    const s = await setup(5);
    const [big, small] = [await s.mk(65000), await s.mk(6000)];
    await C.coupons.insertOne({ _id: new ObjectId(), code: "OVER700", type: "fixed", value: 10000, minSubtotalPaise: 70000, usageLimit: null, usedCount: 0, perCustomerLimit: null, eligibleProductIds: [], eligibleCategoryIds: [], eligibleBrandIds: [], firstOrderOnly: false, showOnStorefront: false, active: true, createdAt: new Date(), updatedAt: new Date() });
    const o = await order(s, [{ variantId: big, qty: 1 }, { variantId: small, qty: 1 }], { couponCode: "OVER700" }); // 710 − 100, free delivery
    const id = o._id.toHexString();
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    await proposeSubstitution(admin, id, [{ index: 1, qty: 0 }]);
    expect((await C.orders.findOne({ _id: o._id }))!.substitution!.pricing).toMatchObject({ discountPaise: 10000, deliveryFeePaise: 0, totalPaise: 55000 - 1, couponCode: "OVER700" });
  });

  it("a replacement that sold out meanwhile says so, and nothing changes", async () => {
    const s = await setup(1);
    const [a, b] = [await s.mk(70000), await s.mk(65000)];
    const o = await order(s, [{ variantId: a, qty: 1 }]);
    const id = o._id.toHexString();
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    await proposeSubstitution(admin, id, [{ index: 0, variantId: b, qty: 1 }]);
    await adjustStock(admin, { variantId: b, delta: -1, reason: "broken" });
    await expect(decideSubstitution(s.actor, id, true)).rejects.toThrow(/replacement has just sold out/);
    expect(await C.variants.findOne({ _id: new ObjectId(a) })).toMatchObject({ available: 0, reserved: 1 });

    // no answer: the shop takes it back and packs what was ordered; a late "approve" changes nothing
    await startPacking(admin, id);
    await expect(markReady(admin, id)).rejects.toThrow(/Wait for the customer/);
    await withdrawSubstitution(admin, id);
    await expect(decideSubstitution(s.actor, id, true)).rejects.toThrow(/not found/i);
    await markReady(admin, id);
    expect((await C.orders.findOne({ _id: o._id }))!).toMatchObject({ status: "ready_for_dispatch", items: [{ variantId: new ObjectId(a) }] });
  });
});

describe("spreadsheet export", () => {
  it("gives India time, keeps numbers as numbers and disarms text that starts like a formula", () => {
    expect(toCsv([[new Date("2026-11-30T19:35:00Z"), -5, "-5+1", "=HYPERLINK(1)", 'say "hi", ok']])).toBe(`2026-12-01 01:05,-5,'-5+1,'=HYPERLINK(1),"say ""hi"", ok"`);
  });
});

it("a new delivery day can't be in the past", async () => {
  const id = new ObjectId().toHexString();
  await expect(rescheduleOrder(admin, id, new Date(Date.now() - 2 * 86400_000))).rejects.toThrow(/later day/);
  await expect(rescheduleOrder(admin, id, new Date())).rejects.toThrow(/not found/); // today is fine; there is just no such order
});

describe("order again", () => {
  it("uses today's price, caps at stock, skips what's gone, and only for the owner", async () => {
    const s = await setup(10);
    const a = await s.mk(30000);
    const b = await s.mk(20000);
    const o = await order(s, [
      { variantId: a, qty: 3 },
      { variantId: b, qty: 1 },
    ]);
    const id = o._id.toHexString();
    await cancelOrder(s.actor, id, "changed my mind");
    await C.variants.updateOne({ _id: new ObjectId(a) }, { $set: { pricePaise: 28000, available: 2 } });
    await C.variants.updateOne({ _id: new ObjectId(b) }, { $set: { active: false } });
    const r = await reorderItems(s.user.id, id);
    expect(r.unavailable).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ variantId: a, qty: 2, pricePaise: 28000 });
    await expect(reorderItems("someone-else", id)).rejects.toThrow(/not found/i);
  });
});

describe("notify me when it's back", () => {
  it("only for out-of-stock packs; one open request per customer; re-opens after notifying", async () => {
    const s = await setup(1);
    const v = await s.mk(10000);
    await C.variants.updateOne({ _id: new ObjectId(v) }, { $set: { available: 0 } }); // sold out
    const uid = new ObjectId();
    await C.users.insertOne({ _id: uid, name: "Asha Patil", email: `${uid}@t.invalid`, phoneNumber: "+919800000001", role: "customer", createdAt: new Date() });
    await requestRestock(uid.toHexString(), v);
    await requestRestock(uid.toHexString(), v); // twice: still one request
    let list = await restockWaitlist();
    const mine = list.find((w) => w.variantId === v)!;
    expect(mine.requests).toHaveLength(1);
    expect(mine.requests[0]).toMatchObject({ name: "Asha Patil", phone: "+919800000001" });
    expect(await markRestockNotified(admin, v)).toBe(1);
    expect((await restockWaitlist()).some((w) => w.variantId === v)).toBe(false);
    await requestRestock(uid.toHexString(), v);
    list = await restockWaitlist();
    expect(list.find((w) => w.variantId === v)?.requests).toHaveLength(1);
    // in stock again: no request needed
    await receiveStock(admin, { variantId: v, qty: 3, batchNo: "R" + ++n, expiryDate: new Date(Date.now() + 60 * 86400_000) });
    await expect(requestRestock(uid.toHexString(), v)).rejects.toThrow(/in stock/i);
  });
});

describe("verified-buyer reviews", () => {
  it("delivered orders only, one per product, hidden until approved", async () => {
    const s = await setup(5);
    const v = await s.mk(30000);
    const o = await order(s, [{ variantId: v, qty: 1 }]);
    const id = o._id.toHexString();
    const productId = o.items[0].productId.toHexString();
    const user = { id: s.user.id, name: "Asha Patil" };
    await expect(submitReview(user, { orderId: id, productId, rating: 5 })).rejects.toThrow(/delivered/i);
    await C.orders.updateOne({ _id: o._id }, { $set: { status: "delivered" } }); // delivery flow is covered elsewhere
    await expect(submitReview(user, { orderId: id, productId: new ObjectId().toHexString(), rating: 5 })).rejects.toThrow(/isn't in that order/i);
    await expect(submitReview({ ...user, id: "someone-else" }, { orderId: id, productId, rating: 5 })).rejects.toThrow(/not found/i);
    await expect(submitReview(user, { orderId: id, productId, rating: 0 })).rejects.toThrow(/stars/i);
    await submitReview(user, { orderId: id, productId, rating: 4, text: "  Crisp   and fresh  " });
    await submitReview(user, { orderId: id, productId, rating: 5 }); // replaces, still one
    const all = await C.reviews.find({ productId: o.items[0].productId }).toArray();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ rating: 5, status: "pending", name: "Asha P." });
    expect(all[0].text).toBeUndefined();
    // an edit made after the admin loaded the page must not be published unread
    await expect(moderateReview(admin, String(all[0]._id), true, new Date(0).toISOString())).rejects.toThrow(/changed/);
    await moderateReview(admin, String(all[0]._id), true, all[0].createdAt.toISOString());
    expect((await C.reviews.findOne({ _id: all[0]._id }))!.status).toBe("approved");
    // editing sends it back for checking
    await submitReview(user, { orderId: id, productId, rating: 3, text: "Crisp   and fresh" });
    expect(await C.reviews.findOne({ _id: all[0]._id })).toMatchObject({ status: "pending", rating: 3, text: "Crisp and fresh" });
    expect(publicName("Krish")).toBe("Krish");
  });
});

describe("the team", () => {
  it("creates people, gives existing accounts a role, and protects your own", async () => {
    const me: Actor = { id: new ObjectId().toHexString(), role: "admin", name: "Owner" };
    const person = async (phone: string, role: "customer" | "delivery" = "customer") => {
      const _id = new ObjectId();
      await C.users.insertOne({ _id, name: "Regular", email: `${_id}@t.invalid`, phoneNumber: `+91${phone}`, role, ...(role === "delivery" ? { partnerType: "permanent" as const } : {}), createdAt: new Date() });
      return _id;
    };
    const get = async (_id: ObjectId) => (await C.users.findOne({ _id }))!;

    await expect(addTeamMember(me, { name: "New Admin", phone: "9844444441", role: "admin", password: "short-pass" })).rejects.toThrow(/at least 12/);
    expect(await addTeamMember(me, { name: "New Admin", phone: "9844444441", role: "admin", password: "long-enough-pass" })).toMatchObject({ existing: false });
    const created = (await C.users.findOne({ phoneNumber: "+919844444441" }))!;
    expect(created.role).toBe("admin");
    await expect(addTeamMember(me, { name: "Again", phone: "9844444441", role: "admin" })).rejects.toThrow(/already an admin/);

    const cust = await person("9844444442");
    await C.sessions.insertOne({ userId: cust, token: "t1" });
    expect(await addTeamMember(me, { name: "", phone: "9844444442", role: "admin" })).toMatchObject({ name: "Regular", existing: true });
    expect((await get(cust)).role).toBe("admin");
    expect(await C.sessions.countDocuments({ userId: cust })).toBe(0); // signs in again as an admin

    await expect(setTeamRole(me, me.id, "customer")).rejects.toThrow(/your own/);
    await expect(setUserDisabled(me, me.id, true)).rejects.toThrow(/your own/);
    await setTeamRole(me, String(created._id), "customer");
    expect((await get(created._id)).role).toBe("customer");

    // picked from the list of customers, then back
    const rider = await person("9844444443");
    await setTeamRole(me, String(rider), "delivery");
    expect(await get(rider)).toMatchObject({ role: "delivery", partnerType: "permanent" });
    await setTeamRole(me, String(rider), "customer");
    expect(await get(rider)).toMatchObject({ role: "customer", partnerType: null });

    const paused = await person("9844444444");
    await setUserDisabled(me, String(paused), true);
    await expect(setTeamRole(me, String(paused), "admin")).rejects.toThrow(/paused/);
  });
});

describe("adding a product in one step", () => {
  const base = { name: "Test Sev", netQty: 250, netUnit: "g" as const, mrpPaise: 9000, pricePaise: 8500, qty: 10, batchNo: "B1", expiryDate: new Date(Date.now() + 60 * 86400_000), publish: true };
  it("checks everything first, then creates product, pack, stock and any new brand or category", async () => {
    const before = await C.products.countDocuments();
    await expect(quickAddProduct(admin, { ...base, newBrand: "Fresh Brand", newCategory: "Fresh Shelf", pricePaise: 9500 })).rejects.toThrow(/higher than the MRP/);
    await expect(quickAddProduct(admin, { ...base, newBrand: "Fresh Brand", newCategory: "Fresh Shelf", expiryDate: undefined })).rejects.toThrow(/expiry/i);
    await expect(quickAddProduct(admin, { ...base, newCategory: "Fresh Shelf" })).rejects.toThrow(/brand/i);
    // nothing half-made
    expect(await C.products.countDocuments()).toBe(before);
    expect(await C.brands.countDocuments({ name: "Fresh Brand" })).toBe(0);

    const id = await quickAddProduct(admin, { ...base, newBrand: "Fresh Brand", newCategory: "Fresh Shelf" });
    const p = (await C.products.findOne({ _id: new ObjectId(id) }))!;
    expect(p).toMatchObject({ name: "Test Sev", status: "active" });
    const v = (await C.variants.findOne({ productId: p._id }))!;
    expect(v).toMatchObject({ label: "250 g", mrpPaise: 9000, pricePaise: 8500, available: 10 });
    expect(v.sku).toMatch(/^[A-Z0-9-]+$/);

    // the same brand and shelf typed again (any capitals) are reused; no stock, saved as a draft
    const id2 = await quickAddProduct(admin, { ...base, name: "Second", newBrand: "fresh brand", newCategory: "FRESH SHELF", qty: 0, expiryDate: undefined, publish: false });
    expect(await C.brands.countDocuments({ name: /^fresh brand$/i })).toBe(1);
    expect(await C.categories.countDocuments({ name: /^fresh shelf$/i })).toBe(1);
    expect((await C.products.findOne({ _id: new ObjectId(id2) }))!.status).toBe("draft");
  });
});

describe("WhatsApp order updates", () => {
  const base = { number: "1042", paymentMethod: "upi" as const, paymentStatus: "awaiting_payment" as const, amountReceivedPaise: 0, address: { name: "Asha Patil" }, pricing: { totalPaise: 65000 } };
  it("matches the order's stage", () => {
    const placed = orderUpdateMessages({ ...base, status: "placed" }, "Varad Creations", "https://x/orders/1");
    expect(placed.map((m) => m.label)).toEqual(["Payment reminder", "General"]);
    expect(placed[0].text).toContain("Hi Asha");
    expect(placed[0].text).toContain("₹650");
    const out = orderUpdateMessages({ ...base, paymentMethod: "cod", paymentStatus: "cod_pending" as never, status: "out_for_delivery" }, "Varad Creations", "l");
    expect(out[0].text).toMatch(/out for delivery today\. Please keep ₹650 ready\./);
  });
});

describe("coupons on cancellation", () => {
  it("cancelling releases the coupon use", async () => {
    const s = await setup(5, 70000);
    const v = await s.mk(70000);
    await C.coupons.insertOne({
      _id: new ObjectId(), code: "ONEUSE", type: "fixed", value: 5000, minSubtotalPaise: 0, usageLimit: 1, usedCount: 0, perCustomerLimit: 1,
      eligibleProductIds: [], eligibleCategoryIds: [], eligibleBrandIds: [], firstOrderOnly: false, showOnStorefront: false, active: true, createdAt: new Date(), updatedAt: new Date(),
    });
    const o = await order(s, [{ variantId: v, qty: 1 }], { couponCode: "ONEUSE", paymentMethod: "cod" });
    expect(o.pricing.discountPaise).toBe(5000);
    await expect(order(s, [{ variantId: v, qty: 1 }], { couponCode: "ONEUSE", paymentMethod: "cod" })).rejects.toThrow();
    await cancelOrder(s.actor, o._id.toHexString(), "test");
    expect((await C.coupons.findOne({ code: "ONEUSE" }))!.usedCount).toBe(0);
    const again = await order(s, [{ variantId: v, qty: 1 }], { couponCode: "ONEUSE", paymentMethod: "cod" });
    expect(again.pricing.discountPaise).toBe(5000);
    await confirmOrder(admin, again._id.toHexString());
  });
});

describe("expiry and segregation", () => {
  it("expired sellable batches are segregated; reserved units raise an alert", async () => {
    const s = await setup(4);
    const v = await s.mk(10000);
    const batch = await C.batches.findOne({ variantId: new ObjectId(v), status: "sellable" });
    await order(s, [{ variantId: v, qty: 1 }], { paymentMethod: "cod" });
    await C.batches.updateOne({ _id: batch!._id }, { $set: { expiryDate: new Date(Date.now() - 86400_000) } });
    expect(await expireBatches()).toBeGreaterThan(0);
    expect(await C.variants.findOne({ _id: new ObjectId(v) })).toMatchObject({ available: 0, reserved: 1 });
    expect(await C.batches.findOne({ variantId: new ObjectId(v), status: "expired" })).toMatchObject({ qty: 3 });
    expect(await C.alerts.countDocuments({ kind: "expired_reserved", ref: batch!._id.toHexString() })).toBe(1);
  });

  it("returned stock is not sellable until inspected, and expired stock can never be restocked", async () => {
    const s = await setup(2);
    const v = await s.mk(10000);
    const b = await C.batches.findOne({ variantId: new ObjectId(v), status: "sellable" });
    await moveBatch(admin, { batchId: b!._id.toHexString(), qty: 1, to: "damaged", reason: "crushed" });
    expect((await C.variants.findOne({ _id: new ObjectId(v) }))!.available).toBe(1);
    const damaged = await C.batches.findOne({ variantId: new ObjectId(v), status: "damaged" });
    await expect(moveBatch(admin, { batchId: damaged!._id.toHexString(), qty: 1, to: "sellable", reason: "oops" })).rejects.toThrow(/Cannot move/);
  });
});

describe("signed private-file links", () => {
  it("accepts a fresh signature and rejects tampering or expiry", () => {
    const id = new ObjectId().toHexString();
    const u = new URL(signFileUrl(id, 60), "http://x");
    expect(verifyFileSig(id, u.searchParams.get("exp")!, u.searchParams.get("sig")!)).toBe(true);
    expect(verifyFileSig(new ObjectId().toHexString(), u.searchParams.get("exp")!, u.searchParams.get("sig")!)).toBe(false);
    expect(verifyFileSig(id, String(Number(u.searchParams.get("exp")) + 1), u.searchParams.get("sig")!)).toBe(false);
    expect(verifyFileSig(id, "1", u.searchParams.get("sig")!)).toBe(false);
  });
});

describe("private uploads", () => {
  it("stores real images privately and rejects disguised files", async () => {
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a00000000049454e44ae426082", "hex");
    const id = await savePrivateFile(new File([png], "proof.png", { type: "image/png" }), { ownerId: "u1", orderId: "o1", kind: "payment_proof" });
    const f = await readPrivateFile(id);
    expect(f).toMatchObject({ contentType: "image/png", ownerId: "u1" });
    expect(f!.buf.equals(png)).toBe(true);
    const fake = new File(["<svg onload=alert(1)>"], "x.png", { type: "image/png" });
    await expect(savePrivateFile(fake, { ownerId: "u1", orderId: "o1", kind: "payment_proof" })).rejects.toThrow(/Only JPEG, PNG or WebP/);
  });
});

describe("public photos", () => {
  const pack = () =>
    sharp({ create: { width: 200, height: 200, channels: 3, background: "white" } })
      .composite([{ input: { create: { width: 60, height: 80, channels: 3, background: "red" } }, left: 70, top: 60 }])
      .png()
      .toBuffer();

  it("saves a trimmed WebP and reads it back; banners keep their margins", async () => {
    process.env.UPLOADS_DIR = await mkdtemp(path.join(tmpdir(), "varad-uploads-"));
    const url = await savePublicImage(new File([new Uint8Array(await pack())], "a.png"), "products");
    expect(url).toMatch(/^\/uploads\/products\/[\w-]+\.webp$/);
    const f = await readPublicImage(url.replace("/uploads/", ""));
    expect(f!.contentType).toBe("image/webp");
    expect(await sharp(f!.buf).metadata()).toMatchObject({ width: 60, height: 80 });
    expect(await sharp(await processImage(await pack(), "banners")).metadata()).toMatchObject({ width: 200, height: 200 });
    delete process.env.UPLOADS_DIR;
  });
  it("survives a flat-colour photo, refuses a corrupt one and any path outside the folder", async () => {
    const flat = await sharp({ create: { width: 50, height: 50, channels: 3, background: "white" } }).png().toBuffer();
    expect((await processImage(flat, "products")).length).toBeGreaterThan(0);
    await expect(processImage(Buffer.from("nope"), "products")).rejects.toThrow(/could not be read/);
    for (const p of ["../../.env.local", "products/../../../package.json", "products/a.svg", "other/a.webp"]) expect(await readPublicImage(p)).toBeNull();
  });
});

describe("policy renderer", () => {
  it("escapes HTML, marks missing facts, only allows safe links", () => {
    const html = renderPolicy("## Hi <script>x</script>\nCall {{phone}} or {{email}}\n- [ok](/terms)\n- [bad](javascript:alert(1))", { phone: "+91 1" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("+91 1");
    expect(html).toContain("[to be added: email]");
    expect(html).toContain('<a href="/terms">ok</a>');
    expect(html).not.toContain('href="javascript');
  });
});
