import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import type { Actor } from "@/server/core";
import { moveBatch, receiveStock } from "@/server/inventory";
import { buildQuote, cancelOrder, placeOrder, waitingOrders } from "@/server/orders";
import { submitUpiReference } from "@/server/payments";
import { applyStockSheet, parseCsv, planStockSheet, readDay, stockSheet } from "@/server/stock-sheet";

const admin: Actor = { id: "admin1", role: "admin", name: "Admin" };
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe("reading a spreadsheet", () => {
  it("understands the ways a date gets typed or rewritten by Excel, day first", () => {
    for (const t of ["31-Mar-2027", "31-mar-27", "31 March 2027", "31/03/2027", "31-3-27", "31.03.2027", "2027-03-31"]) expect(day(readDay(t)), t).toBe("2027-03-31");
    expect(day(readDay("04/03/2027"))).toBe("2027-03-04");
    for (const t of ["", "3/31/2027", "31-Feb-2027", "Mar 2027", "31-Foo-2027", "soon"]) expect(readDay(t), t).toBeNull();
  });
  it("reads quotes, commas, both line endings, Excel's first mark and guarded cells", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""",2\r\n,\r\n\'-5,"two\nlines"\n')).toEqual([["a", "b"], ['x, "y"', "2"], ["-5", "two\nlines"]]);
    expect(parseCsv("a,,c\n1,2,")).toEqual([["a", "", "c"], ["1", "2", ""]]);
  });
});

let n = 0;
async function pack(kind: "food" | "nonfood", batches: { qty: number; batchNo: string; expiry?: string }[]) {
  const now = new Date();
  const productId = new ObjectId();
  const brandId = (await C.brands.insertOne({ _id: new ObjectId(), slug: "sb" + ++n, name: "Brand, one", visible: true, sortOrder: 0, createdAt: now, updatedAt: now })).insertedId;
  const categoryId = (await C.categories.insertOne({ _id: new ObjectId(), slug: "sc" + n, name: "C", kind, visible: true, sortOrder: 0, createdAt: now, updatedAt: now })).insertedId;
  await C.products.insertOne({ _id: productId, slug: "sp" + n, name: "Sev " + n, brandId, categoryId, kind, description: "", images: [], labelImages: [], status: "active", featured: false, bestseller: false, tags: [], attributes: [], searchText: "s", createdAt: now, updatedAt: now });
  const _id = new ObjectId();
  const sku = "SKU-" + n;
  await C.variants.insertOne({ _id, productId, sku, label: "250 g", mrpPaise: 30000, pricePaise: 30000, available: 0, reserved: 0, lowStockThreshold: 1, active: true, sortOrder: 0, createdAt: now, updatedAt: now });
  for (const b of batches) await receiveStock(admin, { variantId: _id.toHexString(), qty: b.qty, batchNo: b.batchNo, expiryDate: b.expiry ? new Date(b.expiry) : undefined });
  return { _id, id: _id.toHexString(), sku };
}
const stock = async (p: { _id: ObjectId }) => {
  const v = (await C.variants.findOne({ _id: p._id }))!;
  const b = await C.batches.find({ variantId: p._id, status: "sellable", qty: { $gt: 0 } }).sort({ expiryDate: 1 }).toArray();
  return { available: v.available, reserved: v.reserved, batches: b.map((x) => [x.batchNo, x.qty, day(x.expiryDate ?? null)]) };
};
async function order(items: { variantId: string; qty: number }[], paymentMethod: "cod" | "upi") {
  const user = { id: new ObjectId().toHexString(), name: "T" };
  const addr = await C.addresses.insertOne({ _id: new ObjectId(), userId: user.id, label: "Home", isDefault: true, name: "T", phone: "+919800000000", flat: "1", building: "B", street: "S", pincode: "411028", city: "Pune", createdAt: new Date() });
  const q = await buildQuote(items, { userId: user.id });
  return placeOrder(user, { idempotencyKey: new ObjectId().toHexString(), items, addressId: addr.insertedId.toHexString(), paymentMethod, expectedTotalPaise: q.quote.totalPaise });
}
const HEAD = "sku,count,batch_no,expiry_date\n";

beforeAll(async () => {
  await db.dropDatabase();
  await ensureIndexes();
  await C.settings.insertOne({ ...DEFAULT_SETTINGS, upi: { vpa: "t@invalid", payeeName: "T" } });
});
afterAll(() => client.close());

describe("stock sheet", () => {
  it("lists every batch, and leaves invented batch numbers and dates blank", async () => {
    const real = await pack("food", [{ qty: 4, batchNo: "A1", expiry: "2028-03-31" }, { qty: 6, batchNo: "A2", expiry: "2028-05-01" }]);
    const invented = await pack("food", [{ qty: 9, batchNo: "SAMPLE-B7", expiry: "2028-03-31" }]);
    const empty = await pack("food", []);
    const [head, ...rows] = parseCsv(await stockSheet());
    expect(head).toEqual(["sku", "brand", "product", "pack", "now", "count", "batch_no", "expiry_date"]);
    const of = (p: { sku: string }) => rows.filter((r) => r[0] === p.sku).map((r) => [r[1], ...r.slice(3)]);
    expect(of(real)).toEqual([["Brand, one", "250 g", "4", "", "A1", "31-Mar-2028"], ["Brand, one", "250 g", "6", "", "A2", "01-May-2028"]]);
    expect(of(invented)).toEqual([["Brand, one", "250 g", "9", "", "", ""]]);
    expect(of(empty)).toEqual([["Brand, one", "250 g", "0", "", "", ""]]);
    // an untouched sheet changes nothing
    await expect(planStockSheet(await stockSheet())).rejects.toThrow(/No counts/);
  });

  it("replaces a counted pack's batches, keeps what open orders hold, and leaves everything else alone", async () => {
    const a = await pack("food", [{ qty: 10, batchNo: "SAMPLE-B1", expiry: "2028-01-01" }]);
    const b = await pack("food", [{ qty: 5, batchNo: "B1", expiry: "2028-01-01" }]);
    const damaged = (await C.batches.findOne({ variantId: a._id }))!;
    await moveBatch(admin, { batchId: damaged._id.toHexString(), qty: 2, to: "damaged", reason: "torn" });
    await order([{ variantId: a.id, qty: 3 }], "cod");
    const text = `${HEAD}${a.sku},12,L-88,31-Mar-2028\n${a.sku},4,L-90,30/06/2028\n${b.sku},,B1,01-Jan-2028\n`;

    expect(await planStockSheet(text)).toMatchObject([{ sku: a.sku, outcome: "change", from: 8, to: 16, reserved: 3 }]);
    expect((await stock(a)).available).toBe(5); // looking changes nothing

    expect(await applyStockSheet(admin, text)).toBe(1);
    expect(await stock(a)).toEqual({ available: 13, reserved: 3, batches: [["L-88", 12, "2028-03-31"], ["L-90", 4, "2028-06-30"]] });
    expect(await stock(b)).toEqual({ available: 5, reserved: 0, batches: [["B1", 5, "2028-01-01"]] });
    expect(await C.batches.countDocuments({ variantId: a._id, status: "damaged", qty: 2 })).toBe(1);
    expect(await C.movements.findOne({ variantId: a._id, type: "adjust" })).toMatchObject({ qty: 8, by: "admin1", reason: "Stock sheet" });
    expect(await C.audit.countDocuments({ action: "stock.sheet" })).toBe(1);

    expect(await planStockSheet(text)).toMatchObject([{ outcome: "same" }]);
    expect(await applyStockSheet(admin, text)).toBe(0); // uploading it twice is harmless
  });

  it("explains rows it can't use and still applies the good ones", async () => {
    const [ok, held, food, toy] = [await pack("food", [{ qty: 1, batchNo: "X", expiry: "2028-01-01" }]), await pack("food", [{ qty: 5, batchNo: "X", expiry: "2028-01-01" }]), await pack("food", []), await pack("nonfood", [])];
    await order([{ variantId: held.id, qty: 4 }], "cod");
    const why = async (row: string) => {
      const [p] = await planStockSheet(HEAD + row);
      return p.outcome === "error" ? p.error : p.outcome;
    };
    expect(await why("NOPE,5,A,31-Mar-2028")).toMatch(/No pack/);
    expect(await why(`${held.sku},3,A,31-Mar-2028`)).toMatch(/4 are held/);
    expect(await why(`${food.sku},5,A,`)).toMatch(/Add the expiry/);
    expect(await why(`${food.sku},5,A,3/31/2028`)).toMatch(/Can’t read/);
    expect(await why(`${food.sku},5,A,31-Mar-2020`)).toMatch(/has passed/);
    expect(await why(`${food.sku},5,A,31-Mar-2082`)).toMatch(/Check the year/);
    for (const bad of ["-1", "2.5", "ten", "1e3"]) expect(await why(`${food.sku},${bad},A,31-Mar-2028`)).toMatch(/whole number/);
    expect(await why(`${food.sku},5,A,31-Mar-2028\n${food.sku},,B,30-Apr-2028`)).toMatch(/more than one row/);
    expect(await why(`${toy.sku},5,,`)).toBe("change"); // no expiry on a lunch box

    expect(await applyStockSheet(admin, `${HEAD}${ok.sku},0,,\n${food.sku},5,A,\nNOPE,1,A,31-Mar-2028`)).toBe(1);
    expect(await stock(ok)).toEqual({ available: 0, reserved: 0, batches: [] });
    expect((await stock(food)).available).toBe(0);
  });

  it("refuses files that aren't the sheet", async () => {
    await expect(planStockSheet("PK\u0003\u0004rest")).rejects.toThrow(/Excel file/);
    await expect(planStockSheet("name,price\nSev,10")).rejects.toThrow(/isn’t the stock sheet/);
    await expect(planStockSheet("")).rejects.toThrow(/isn’t the stock sheet/);
    await expect(planStockSheet("x".repeat(300_001))).rejects.toThrow(/too big/);
  });
});

describe("new-order alert", () => {
  it("lists an order once the shop can act on it, until it's dealt with", async () => {
    const p = await pack("food", [{ qty: 20, batchNo: "N", expiry: "2028-01-01" }]);
    const cod = await order([{ variantId: p.id, qty: 1 }], "cod");
    const upi = await order([{ variantId: p.id, qty: 1 }], "upi");
    const waiting = async () => (await waitingOrders()).map((o) => o.number);
    expect(await waiting()).toContain(cod.number);
    expect(await waiting()).not.toContain(upi.number); // nothing paid yet
    await submitUpiReference({ id: upi.userId, role: "customer" }, upi._id.toHexString(), { reference: "ABC123456789" });
    expect((await waitingOrders())[0]).toEqual({ id: upi._id.toHexString(), number: upi.number, totalPaise: upi.pricing.totalPaise, paymentMethod: "upi", pincode: "411028" });
    await cancelOrder(admin, cod._id.toHexString(), "test");
    expect(await waiting()).not.toContain(cod.number);
  });
});
