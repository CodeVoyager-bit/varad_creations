import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { isLapsedUpi, isUnconfirmedUpi } from "@/lib/order-rules";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { IPHONE_UPI_APPS, iphoneAppHref } from "@/lib/upi-apps";
import type { Actor } from "@/server/core";
import { receiveStock } from "@/server/inventory";
import { buildQuote, cancelOrder, placeOrder, processReservationExpiries, proposeSubstitution } from "@/server/orders";
import { markNoPayment, requestClarification, submitUpiReference, verifyUpiPayment } from "@/server/payments";
import { upiLink } from "@/server/upi";

const admin: Actor = { id: "admin1", role: "admin", name: "Admin" };
let n = 0;

async function product(pricePaise: number, stock = 50) {
  const now = new Date();
  const at = { createdAt: now, updatedAt: now };
  const cat = await C.categories.insertOne({ _id: new ObjectId(), slug: `c${++n}`, name: "Namkeen", kind: "food", visible: true, sortOrder: 0, ...at });
  const brand = await C.brands.insertOne({ _id: new ObjectId(), slug: `b${++n}`, name: "Brand", visible: true, sortOrder: 0, ...at });
  const p = await C.products.insertOne({ _id: new ObjectId(), slug: `p${++n}`, name: "Sev", brandId: brand.insertedId, categoryId: cat.insertedId, kind: "food", description: "", images: [], labelImages: [], status: "active", featured: false, bestseller: false, tags: [], attributes: [], searchText: "sev", ...at });
  const v = await C.variants.insertOne({ _id: new ObjectId(), productId: p.insertedId, sku: `S${++n}`, label: "250 g", mrpPaise: pricePaise, pricePaise, available: 0, reserved: 0, lowStockThreshold: 5, active: true, sortOrder: 0, ...at });
  const variantId = v.insertedId.toHexString();
  await receiveStock(admin, { variantId, qty: stock, batchNo: "A", expiryDate: new Date(Date.now() + 90 * 86400_000) });
  return variantId;
}

async function order(variantId: string, extra: Partial<Parameters<typeof placeOrder>[1]> = {}) {
  const userId = new ObjectId().toHexString();
  const a = await C.addresses.insertOne({ _id: new ObjectId(), userId, label: "Home", isDefault: true, name: "Test", phone: "+919800000000", flat: "1", building: "Sadhana Society", street: "Hadapsar", pincode: "411028", city: "Pune", createdAt: new Date() });
  const items = [{ variantId, qty: 1 }];
  const { quote } = await buildQuote(items, { userId, couponCode: extra.couponCode });
  const o = await placeOrder({ id: userId, name: "Customer" }, { idempotencyKey: new ObjectId().toHexString(), items, addressId: a.insertedId.toHexString(), paymentMethod: "upi", expectedTotalPaise: quote.totalPaise, ...extra });
  return { o, id: o._id.toHexString(), actor: { id: userId, role: "customer", name: "Customer" } as Actor, shown: quote.totalPaise };
}
const get = async (id: string) => (await C.orders.findOne({ _id: new ObjectId(id) }))!;
const lapse = async (id: string) => {
  await C.orders.updateOne({ _id: new ObjectId(id) }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
  await processReservationExpiries();
};

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  await db.dropDatabase();
  await ensureIndexes();
  await C.settings.insertOne({ ...DEFAULT_SETTINGS, upi: { vpa: "shop@invalid", payeeName: "Shop & Co" } });
});
afterAll(() => client.close());

describe("every UPI order asks for its own amount", () => {
  it("same total at the same moment, different products: still different amounts, never above the total", async () => {
    const variants = await Promise.all(Array.from({ length: 8 }, () => product(65000)));
    const orders = await Promise.all(variants.map((v) => order(v)));
    const amounts = orders.map((x) => x.o.pricing.totalPaise);
    expect(new Set(amounts).size).toBe(8);
    expect([...amounts].sort((a, b) => b - a)).toEqual([64999, 64998, 64997, 64996, 64995, 64994, 64993, 64992]);
    for (const { o, shown } of orders) expect(o.pricing.totalPaise + o.pricing.roundOffPaise!).toBe(shown);
  });

  it("an amount stays taken after its order is cancelled, and cash orders keep the round total", async () => {
    const v = await product(70000);
    const first = await order(v);
    await cancelOrder(admin, first.id, "test");
    expect((await order(v)).o.pricing.totalPaise).toBe(69998);
    const cash = await order(v, { paymentMethod: "cod" });
    expect(cash.o.pricing).toMatchObject({ totalPaise: 70000 });
    expect(cash.o.pricing.roundOffPaise).toBeUndefined();
  });

  it("frees an amount after a week, and past 99 falls back to the plain total", async () => {
    const v = await product(80000, 150);
    const { o } = await order(v);
    expect(o.pricing.totalPaise).toBe(79999);
    await C.orders.updateOne({ _id: o._id }, { $set: { createdAt: new Date(Date.now() - 8 * 86400_000) } });
    expect((await order(v)).o.pricing.totalPaise).toBe(79999);
    const { _id: _, number: _n, ...rest } = o;
    await C.orders.insertMany(Array.from({ length: 98 }, (_x, i) => ({ ...rest, _id: new ObjectId(), number: `F${i}`, idempotencyKey: `f${i}`, stock: "released" as const, reservationExpiresAt: null, createdAt: new Date(), pricing: { ...o.pricing, totalPaise: 79998 - i } })));
    expect((await order(v)).o.pricing.totalPaise).toBe(80000);
  });
});

describe("checking the money", () => {
  it("“I've paid” works without a transaction ID and never confirms by itself", async () => {
    const { id, actor, o } = await order(await product(61000));
    expect(isUnconfirmedUpi(o)).toBe(true);
    await submitUpiReference(actor, id, {});
    const claimed = await get(id);
    expect(claimed).toMatchObject({ status: "placed", paymentStatus: "verification_pending" });
    expect(isUnconfirmedUpi(claimed)).toBe(true);
    await submitUpiReference(actor, id, { reference: "4123 4567 8901" }); // added afterwards, as the app shows it
    expect((await get(id)).upi!.reference).toBe("412345678901");
    expect((await get(id)).upi!.submittedAt).toEqual(claimed.upi!.submittedAt); // still the time they said they paid
    await expect(submitUpiReference(actor, id, { reference: "no!" })).rejects.toThrow(/transaction ID/);
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    expect(await get(id)).toMatchObject({ status: "confirmed", paymentStatus: "paid", amountReceivedPaise: 60999 });
  });

  it("accepts a customer's rounded-up amount and bills what was paid, but nothing outside that", async () => {
    const { id } = await order(await product(62000));
    await expect(verifyUpiPayment(admin, id, { amountPaise: 61998 })).rejects.toThrow(/must match/);
    await expect(verifyUpiPayment(admin, id, { amountPaise: 62001 })).rejects.toThrow(/must match/);
    await verifyUpiPayment(admin, id, { amountPaise: 62000, accept: true });
    expect(await get(id)).toMatchObject({ amountReceivedPaise: 62000, pricing: { totalPaise: 62000, roundOffPaise: 0 } });
  });

  it("a UTR the admin reads off the statement can't confirm a second order", async () => {
    const v = await product(63000);
    const [a, b] = [await order(v), await order(v)];
    await verifyUpiPayment(admin, a.id, { amountPaise: a.o.pricing.totalPaise, reference: "777788889999" });
    await expect(verifyUpiPayment(admin, b.id, { amountPaise: b.o.pricing.totalPaise, reference: "777788889999" })).rejects.toThrow(/already confirmed order/);
    expect((await get(b.id)).paymentStatus).toBe("awaiting_payment");
  });

  it("swapping for something of the same price needs no refund and no extra money", async () => {
    const [v, other] = [await product(64000), await product(64000)];
    const { id, o } = await order(v);
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true });
    await proposeSubstitution(admin, id, [{ index: 0, variantId: other, qty: 1 }]);
    expect((await get(id)).substitution!.pricing.totalPaise).toBe(o.pricing.totalPaise);
  });
});

describe("paid, but the time to pay had ended", () => {
  it("the customer can say so, and the shop brings the order back with its stock and coupon", async () => {
    const v = await product(90000, 2);
    await C.coupons.insertOne({ _id: new ObjectId(), code: "LATE", type: "fixed", value: 10000, minSubtotalPaise: 0, usageLimit: null, usedCount: 0, perCustomerLimit: null, eligibleProductIds: [], eligibleCategoryIds: [], eligibleBrandIds: [], firstOrderOnly: false, showOnStorefront: false, active: true, createdAt: new Date(), updatedAt: new Date() });
    const { id, actor, o } = await order(v, { couponCode: "LATE" });
    await lapse(id);
    const gone = await get(id);
    expect(isLapsedUpi(gone)).toBe(true);
    expect((await C.coupons.findOne({ code: "LATE" }))!.usedCount).toBe(0);

    await submitUpiReference(actor, id, {});
    expect(await get(id)).toMatchObject({ status: "cancelled", paymentStatus: "verification_pending", exception: expect.stringMatching(/says they paid/) });
    await verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true, reopen: true });
    const back = await get(id);
    expect(back).toMatchObject({ status: "confirmed", paymentStatus: "paid", stock: "allocated", exception: null });
    expect(back.cancelReason).toBeUndefined();
    expect(back.cancelledBy).toBeUndefined();
    expect((await C.coupons.findOne({ code: "LATE" }))!.usedCount).toBe(1);
    expect(await C.variants.findOne({ _id: new ObjectId(v) })).toMatchObject({ available: 1, reserved: 1 });
  });

  it("with the stock gone nothing changes, and a refund can still be opened", async () => {
    const v = await product(91000, 1);
    const late = await order(v);
    await lapse(late.id);
    await order(v, { paymentMethod: "cod" }); // someone else takes the last one
    const amountPaise = late.o.pricing.totalPaise;
    await expect(verifyUpiPayment(admin, late.id, { amountPaise, accept: true, reopen: true })).rejects.toThrow(/Not enough stock/);
    expect(await get(late.id)).toMatchObject({ status: "cancelled", paymentStatus: "void", amountReceivedPaise: 0 });
    expect(await C.paymentEvents.countDocuments({ orderId: late.o._id, type: "upi_verified" })).toBe(0);
    await verifyUpiPayment(admin, late.id, { amountPaise });
    expect(await get(late.id)).toMatchObject({ status: "cancelled", paymentStatus: "refund_pending", refundPendingPaise: amountPaise });
  });

  it("only a lapsed order comes back: not one the customer or the shop cancelled", async () => {
    const { id, o, actor } = await order(await product(92000));
    await cancelOrder(actor, id, "Changed my mind");
    await expect(submitUpiReference(actor, id, {})).rejects.toThrow(/cancelled/);
    await expect(verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, reopen: true, accept: true })).rejects.toThrow(/brought back/);
  });

  it("asked to check their payment after the stock hold had ended, and silent since: the order still cancels itself", async () => {
    const { id, actor } = await order(await product(94000));
    await submitUpiReference(actor, id, {});
    await lapse(id);
    expect(await get(id)).toMatchObject({ status: "placed", stock: "released" }); // the shop hasn't looked yet
    await requestClarification(admin, id, "We can't find it");
    await processReservationExpiries();
    expect((await get(id)).status).toBe("placed"); // they have until the new deadline
    await lapse(id);
    expect(await get(id)).toMatchObject({ status: "cancelled", paymentStatus: "void", stock: "released" });
  });

  it("money there but the stock gone: the shop reads that the payment is recorded", async () => {
    const v = await product(95000, 1);
    const { id, actor, o } = await order(v);
    await submitUpiReference(actor, id, {});
    await lapse(id);
    await order(v, { paymentMethod: "cod" });
    await expect(verifyUpiPayment(admin, id, { amountPaise: o.pricing.totalPaise, accept: true })).rejects.toThrow(/payment is recorded, but/);
    expect(await get(id)).toMatchObject({ status: "placed", paymentStatus: "paid", amountReceivedPaise: o.pricing.totalPaise });
  });

  it("no money after all: the order stays cancelled and the flag clears", async () => {
    const { id, actor } = await order(await product(93000));
    await lapse(id);
    await submitUpiReference(actor, id, {});
    await markNoPayment(admin, id, "checked");
    expect(await get(id)).toMatchObject({ status: "cancelled", paymentStatus: "void", exception: null });
  });
});

describe("opening the UPI app", () => {
  const link = upiLink({ vpa: "shop@bank", payee: "Shop & Co", amountPaise: 44999, orderNumber: "VC1042" });
  it("asks for the exact amount with the order number as the note", () => {
    expect(link).toBe("upi://pay?pa=shop@bank&pn=Shop%20%26%20Co&am=449.99&cu=INR&tn=Order%20VC1042");
  });
  it("uses the app's own link on iPhone", () => {
    expect(iphoneAppHref(IPHONE_UPI_APPS[0], link)).toBe("gpay://upi/pay?pa=shop@bank&pn=Shop%20%26%20Co&am=449.99&cu=INR&tn=Order%20VC1042");
  });
});
