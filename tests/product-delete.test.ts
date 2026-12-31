import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { deleteProduct, deleteVariant, quickAddProduct, saveProduct, saveVariant } from "@/server/catalog-admin";
import type { Actor } from "@/server/core";
import { buildQuote, cancelOrder, confirmOrder, placeOrder, proposeSubstitution } from "@/server/orders";

const admin: Actor = { id: "a", role: "admin", name: "Admin" };
const user = { id: new ObjectId().toHexString(), name: "Asha" };
const addressId = new ObjectId();
const dir = mkdtempSync(path.join(tmpdir(), "varad-delete-"));
let n = 0;

/** On sale, one pack size, ten in stock. */
async function add() {
  const id = await quickAddProduct(admin, { name: `Sev ${++n}`, newBrand: "Test", newCategory: "Namkeen", netQty: 250, netUnit: "g", mrpPaise: 30000, pricePaise: 30000, qty: 10, expiryDate: new Date(Date.now() + 90 * 86400_000), publish: true });
  return { id, _id: new ObjectId(id), pack: (await C.variants.findOne({ productId: new ObjectId(id) }))!._id };
}
const buy = (pack: ObjectId) =>
  placeOrder(user, { idempotencyKey: new ObjectId().toHexString(), items: [{ variantId: pack.toHexString(), qty: 1 }], addressId: addressId.toHexString(), paymentMethod: "cod", expectedTotalPaise: 30000 });
const left = async (p: { _id: ObjectId; pack: ObjectId }) =>
  Promise.all([C.products.countDocuments({ _id: p._id }), C.variants.countDocuments({ productId: p._id }), ...[C.batches, C.movements, C.priceHistory, C.restockRequests].map((c) => db.collection(c.collectionName).countDocuments({ variantId: p.pack }))]);

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  process.env.UPLOADS_DIR = dir;
  await db.dropDatabase();
  await ensureIndexes();
  await C.settings.insertOne({ ...DEFAULT_SETTINGS, _id: "business", delivery: { ...DEFAULT_SETTINGS.delivery, feePaise: 0 } });
  await C.addresses.insertOne({ _id: addressId, userId: user.id, label: "Home", isDefault: true, name: "Asha", phone: "+919800000000", flat: "1", building: "A", street: "Hadapsar", pincode: "411028", city: "Pune", createdAt: new Date() });
});
afterAll(() => client.close());

it("takes everything of a product nobody ordered, and nothing of another one", async () => {
  const [p, other] = [await add(), await add()];
  mkdirSync(path.join(dir, "products"));
  for (const f of ["one.webp", "back.webp", "clip.mp4", "still.webp", "other.webp"]) writeFileSync(path.join(dir, "products", f), "x");
  const url = (f: string) => `/uploads/products/${f}`;
  await C.products.updateOne({ _id: p._id }, { $set: { images: [url("one.webp")], labelImages: [url("back.webp")], videos: [{ src: url("clip.mp4"), poster: url("still.webp") }] } });
  await C.restockRequests.insertOne({ variantId: p.pack, productId: p._id, userId: user.id, name: "Asha", phone: "+919800000000", createdAt: new Date() });

  const before = await left(other);
  await deleteProduct(admin, p.id);
  expect(await left(p)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(await left(other)).toEqual(before);
  expect(readdirSync(path.join(dir, "products"))).toEqual(["other.webp"]);
  expect(await C.audit.findOne({ action: "product.delete" })).toMatchObject({ entityId: p.id, summary: "Sev 1", before: { packs: [{ available: 10 }] } });

  // a cart that still holds it says so, and the order isn't placed without it
  expect((await buildQuote([{ variantId: p.pack.toHexString(), qty: 1 }])).views).toMatchObject([{ variantId: p.pack.toHexString(), issue: "unavailable" }]);
  await expect(placeOrder(user, { idempotencyKey: "gone", items: [p.pack, other.pack].map((v) => ({ variantId: v.toHexString(), qty: 1 })), addressId: addressId.toHexString(), paymentMethod: "cod", expectedTotalPaise: 30000 })).rejects.toThrow("unavailable");

  // forms still open in another tab can't bring it back
  const was = (await C.products.findOne({ _id: other._id }))!;
  await expect(saveProduct(admin, { ...was, alsoIn: undefined, id: p.id, brandId: String(was.brandId), categoryId: String(was.categoryId) })).rejects.toThrow("deleted");
  await expect(saveVariant(admin, { productId: p.id, label: "1 kg", sku: "NEW", mrpPaise: 100, pricePaise: 100, lowStockThreshold: 5, active: true, sortOrder: 1 })).rejects.toThrow("deleted");
  await expect(deleteProduct(admin, p.id)).rejects.toThrow("already deleted");
  await expect(deleteProduct(admin, "nonsense")).rejects.toThrow("already deleted");
});

it("keeps a product that was ever ordered, also when the order was cancelled, or offered as a replacement", async () => {
  const [p, swap] = [await add(), await add()];
  const o = await buy(p.pack);
  await expect(deleteProduct(admin, p.id)).rejects.toThrow("have ordered");
  await confirmOrder(admin, o._id.toHexString());
  await proposeSubstitution(admin, o._id.toHexString(), [{ index: 0, variantId: swap.pack.toHexString(), qty: 1 }]);
  await expect(deleteProduct(admin, swap.id)).rejects.toThrow("have ordered");
  await cancelOrder(admin, o._id.toHexString(), "test");
  await expect(deleteProduct(admin, p.id)).rejects.toThrow("have ordered");
  expect((await left(p)).slice(0, 3)).toEqual([1, 1, 1]);
  await deleteProduct(admin, swap.id); // never sent, and nobody is waiting for it any more
});

it("keeps a product a coupon is set for: an empty list would open the coupon to the whole shop", async () => {
  const p = await add();
  await C.coupons.insertOne({ _id: new ObjectId(), code: "SEV10", eligibleProductIds: [p._id] } as never);
  await expect(deleteProduct(admin, p.id)).rejects.toThrow("SEV10");
  expect((await C.coupons.findOne({ code: "SEV10" }))!.eligibleProductIds).toHaveLength(1);
});

it("never lets an order through for a product deleted at the same moment", async () => {
  for (let i = 0; i < 8; i++) {
    const p = await add();
    const [order, gone] = await Promise.allSettled([buy(p.pack), deleteProduct(admin, p.id)]);
    expect([order.status, gone.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(await C.products.countDocuments({ _id: p._id })).toBe(order.status === "fulfilled" ? 1 : 0);
  }
});

it("deletes one pack size nobody ordered, and keeps the last one and an ordered one", async () => {
  const p = await add();
  const second = async (label: string) => new ObjectId(await saveVariant(admin, { productId: p.id, label, sku: `${p.id}-${label}`, mrpPaise: 30000, pricePaise: 30000, lowStockThreshold: 5, active: true, sortOrder: 1 }));
  await expect(deleteVariant(admin, p.pack.toHexString())).rejects.toThrow("only pack");
  const big = await second("1 kg");
  await buy(p.pack);
  await expect(deleteVariant(admin, p.pack.toHexString())).rejects.toThrow("have ordered");
  await deleteVariant(admin, big.toHexString());
  expect(await C.variants.countDocuments({ productId: p._id })).toBe(1);
  expect(await C.priceHistory.countDocuments({ variantId: big })).toBe(0);
  await expect(deleteVariant(admin, big.toHexString())).rejects.toThrow("already deleted");

  // two packs deleted at the same moment still leave one
  const q = await add();
  const other = new ObjectId(await saveVariant(admin, { productId: q.id, label: "1 kg", sku: `${q.id}-1`, mrpPaise: 100, pricePaise: 100, lowStockThreshold: 5, active: true, sortOrder: 1 }));
  await Promise.allSettled([deleteVariant(admin, q.pack.toHexString()), deleteVariant(admin, other.toHexString())]);
  expect(await C.variants.countDocuments({ productId: q._id })).toBe(1);
});
