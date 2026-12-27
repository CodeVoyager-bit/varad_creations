import { ObjectId } from "mongodb";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { isIn } from "@/lib/shop-types";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { auditChanges } from "@/server/audit-trail";
import { quickAddProduct, saveProduct, type ProductInput } from "@/server/catalog-admin";
import type { Actor } from "@/server/core";
import { buildQuote } from "@/server/orders";
import { getCatalog } from "@/server/storefront";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const admin: Actor = { id: "a", role: "admin", name: "Admin" };
const now = new Date();
const cat = (slug: string, name: string, visible = true) => ({ _id: new ObjectId(), slug, name, kind: "food" as const, visible, sortOrder: 0, createdAt: now, updatedAt: now });
const [masala, staples, hidden] = [cat("masala", "Masala"), cat("mixes-staples", "Mixes & staples"), cat("gifts", "Gifts", false)];
let id = "";
const save = (over: Partial<ProductInput>) => C.products.findOne({ _id: new ObjectId(id) }).then((p) => saveProduct(admin, { ...p!, id, brandId: String(p!.brandId), categoryId: String(staples._id), alsoIn: undefined, ...over }));
const shown = async () => {
  const { categories, products } = await getCatalog();
  return { cats: Object.fromEntries(categories.map((c) => [c.slug, [c.productCount, ...(c.subs ?? []).map((s) => `${s.name} ${s.count}`)]])), p: products[0], all: products.length };
};

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  await db.dropDatabase();
  await ensureIndexes();
  await C.settings.insertOne({ ...DEFAULT_SETTINGS, _id: "business" });
  await C.categories.insertMany([masala, staples, hidden]);
  id = await quickAddProduct(admin, { name: "Poha Masala", newBrand: "Gangwal", categoryId: String(staples._id), netQty: 100, netUnit: "g", mrpPaise: 7000, pricePaise: 7000, qty: 10, expiryDate: new Date(Date.now() + 90 * 86400_000), publish: true });
});
afterAll(() => client.close());

it("shows one product in every place given, once in each, and only its main one stays when they are cleared", async () => {
  expect((await shown()).cats).toEqual({ masala: [0], "mixes-staples": [1, "Poha, rava & daliya 1"] });

  const at = (c: { _id: ObjectId }, subcategory: string) => ({ categoryId: String(c._id), subcategory });
  await save({ alsoIn: [at(masala, "Poha & jeeravan"), at(masala, "poha & jeeravan"), at(masala, "Chat & sandwich"), at(staples, "Instant mixes"), at(hidden, "Boxes"), at({ _id: new ObjectId() }, "Gone"), { categoryId: "nonsense", subcategory: "x" }] });
  const s = await shown();
  expect(s.cats).toEqual({ masala: [1, "Poha & jeeravan 1", "Chat & sandwich 1"], "mixes-staples": [1, "Instant mixes 1", "Poha, rava & daliya 1"] });
  expect(s.all).toBe(1); // still one product: one page, one stock
  expect([s.p.category.slug, isIn(s.p, "masala"), isIn(s.p, "gifts")]).toEqual(["mixes-staples", true, false]);

  await save({ description: "Changed elsewhere" }); // a save that says nothing about the places leaves them
  expect((await shown()).cats.masala[0]).toBe(1);
  await save({ alsoIn: [] });
  expect((await shown()).cats).toEqual({ masala: [0], "mixes-staples": [1, "Poha, rava & daliya 1"] });
});

it("a coupon for a category counts for the products also shown there", async () => {
  const packId = String((await C.variants.findOne({ productId: new ObjectId(id) }))!._id);
  await C.coupons.insertOne({ _id: new ObjectId(), code: "MASALA", type: "percent", value: 10, minSubtotalPaise: 0, usedCount: 0, eligibleProductIds: [], eligibleCategoryIds: [masala._id], eligibleBrandIds: [], firstOrderOnly: false, active: true, showOnStorefront: false, createdAt: now, updatedAt: now } as never);
  const off = async () => (await buildQuote([{ variantId: packId, qty: 1 }], { couponCode: "MASALA" })).quote.discountPaise;
  expect(await off()).toBe(0);
  await save({ alsoIn: [{ categoryId: String(masala._id), subcategory: "Poha & jeeravan" }] });
  expect(await off()).toBe(700);
});

it("the activity log says where it was added", () => {
  const names = new Map([[String(masala._id), "Masala"]]);
  expect(auditChanges({ alsoIn: [] }, { alsoIn: [{ categoryId: masala._id, subcategory: "Poha & jeeravan" }] }, names)).toEqual([{ label: "Also in", from: "none", to: "Masala · Poha & jeeravan" }]);
});
