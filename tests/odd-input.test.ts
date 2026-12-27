import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { saveCouponA, saveSettingsA, saveVariantA } from "@/app/actions/admin";
import { saveAddress } from "@/app/actions/customer";
import { parseCart } from "@/components/cart-store";
import { register } from "@/instrumentation";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { shownPrice, type ShopProduct } from "@/lib/shop-types";
import { searchKey, searchWords, tenDigits } from "@/lib/typed";
import { createBatch, pickUpBatch } from "@/server/delivery";
import { personMatch } from "@/server/core";
import { publicName } from "@/server/reviews";
import { createPhoneUser } from "@/server/users";

const admin = { id: "64b7f0f0f0f0f0f0f0f0f0f0", role: "admin" as const, name: "Asha" };
vi.mock("@/lib/session", () => ({ requireAdmin: async () => admin, requireUser: async () => ({ id: "u1", role: "customer", name: "Chitra" }), getSession: async () => null, actorOf: (u: unknown) => u }));
vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: () => {}, cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  await db.dropDatabase();
  await ensureIndexes();
});
afterAll(() => client.close());

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const error = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error);

it("sends a redirect's address once, and still allows several cookies", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  await register();
  const res = new ServerResponse(new IncomingMessage(new Socket()));
  for (const h of ["location", "set-cookie"]) res.appendHeader(h, "/a").appendHeader(h, "/a");
  expect(res.getHeaders()).toMatchObject({ location: "/a", "set-cookie": ["/a", "/a"] });
});

it("reads a pasted mobile number", () => {
  for (const s of ["+91 98765 43210", "098765 43210", "98765-43210", "9876543210"]) expect(tenDigits(s)).toBe("9876543210");
  expect(tenDigits("9198765432")).toBe("9198765432"); // a number may itself start with 91
  expect(tenDigits("91987")).toBe("91987"); // still typing
});

it("finds a name typed without its apostrophe, accent or capitals", () => {
  const finds = (typed: string, name: string) => searchWords(typed).every((w) => searchKey(name).includes(w));
  expect(finds("chhedas", "Chheda's")).toBe(true);
  expect(finds("chheda’s KHARI", "Chheda's Khari")).toBe(true);
  expect(finds("nankhataï", "Nankhatai")).toBe(true);
  expect(finds("सेव", "रतलामी सेव")).toBe(true);
  expect(finds("bhujia", "Chheda's")).toBe(false);
});

it("sorts by the price the card shows", () => {
  const v = (pricePaise: number, inStock: boolean) => ({ pricePaise, inStock });
  expect(shownPrice({ variants: [v(5000, false), v(9000, true)] } as ShopProduct)).toBe(9000);
  expect(shownPrice({ variants: [v(5000, false)] } as ShopProduct)).toBe(5000);
});

it("drops cart lines it can't use and keeps the rest", () => {
  const good = { variantId: "a", qty: 2, name: "Sev", brand: "P", label: "200 g", pricePaise: 6500, mrpPaise: 7000, slug: "sev" };
  expect(parseCart(JSON.stringify({ lines: [good, null, { ...good, qty: -5 }, { variantId: "z", qty: 1 }], coupon: "SEV10" }))).toEqual({ lines: [good], coupon: "SEV10" });
  for (const s of [null, "null", "[]", '{"lines":"x"}']) expect(parseCart(s).lines).toEqual([]);
});

it("shortens a surname without cutting a character in half", () => {
  expect(publicName("Asha 😀patil")).toBe("Asha 😀.");
});

it("refuses words where a number belongs, and saves nothing", async () => {
  const { insertedId } = await db.collection("products").insertOne({ slug: "sev" });
  const pack = { productId: String(insertedId), netQty: "250", netUnit: "g", mrp: "90", price: "85" };
  expect(error(await saveVariantA(form({ ...pack, netQty: "abc" })))).toMatch(/pack size as a number/);
  expect(error(await saveVariantA(form({ ...pack, lowStockThreshold: "few" })))).toMatch(/isn't a whole number/);
  expect(await C.variants.countDocuments({})).toBe(0);
  expect((await saveVariantA(form(pack))).ok).toBe(true);

  const coupon = { code: "SEV10", type: "percent", value: "10" };
  expect(error(await saveCouponA(form({ ...coupon, value: "12.5" })))).toMatch(/isn't a whole number/);
  expect(error(await saveCouponA(form({ ...coupon, usageLimit: "0" })))).toMatch(/1 or more/);
  expect(error(await saveCouponA(form({ ...coupon, startsAt: "2027-01-10T10:00", endsAt: "2027-01-01T10:00" })))).toMatch(/end after it starts/);
  expect(await C.coupons.countDocuments({})).toBe(0);
  expect((await saveCouponA(form(coupon))).ok).toBe(true);
});

it("keeps settings that would break the shop out", async () => {
  const d = DEFAULT_SETTINGS;
  const ok = { ...d.address, phone: d.phone, whatsapp: "98900 28882", instagram: "instagram.com/varadcreations2020", deliveryFee: "50", freeAbove: "600", pincodes: "411028", centerLat: "18.5089", centerLng: "73.926", radiusKm: "35" };
  for (const bad of [{ centerLat: "" }, { centerLng: "200" }, { radiusKm: "-3" }, { whatsapp: "12345" }, { instagram: "@varad" }, { windowHours: "0" }]) expect((await saveSettingsA(form({ ...ok, ...bad } as never))).ok, JSON.stringify(bad)).toBe(false);
  expect(await C.settings.countDocuments({})).toBe(0);
  expect((await saveSettingsA(form(ok as never))).ok).toBe(true);
  expect(await C.settings.findOne({})).toMatchObject({ whatsapp: "919890028882", instagram: "https://instagram.com/varadcreations2020", service: { center: { lat: 18.5089, lng: 73.926 } } });
});

it("explains an address in plain words, and moves the default only once it is saved", async () => {
  const a = { label: "Home", name: "Nina", phone: "+91 98765 43210", flat: "1", building: "Sai", street: "MG Road", pincode: "411028", city: "Pune", isDefault: true };
  expect(error(await saveAddress({ ...a, name: "N".repeat(90) }))).toBe("Please shorten the name: up to 80 letters.");
  expect(error(await saveAddress({ ...a, city: "P" }))).toBe("Enter the city");
  const first = await saveAddress(a);
  const second = await saveAddress(a);
  expect(first.ok && second.ok).toBe(true);
  expect(await C.addresses.countDocuments({ isDefault: true })).toBe(1);
  expect((await saveAddress({ ...a, id: String(new ObjectId()) })).ok).toBe(false);
  expect(await C.addresses.countDocuments({ isDefault: true })).toBe(1);
});

it("finds a person by a number copied with spaces", async () => {
  await createPhoneUser({ name: "Nina Rao", phone: "9876543210", password: "right-password", role: "customer" });
  for (const q of ["98765 43210", "+91 98765-43210", "098765", "nina"]) expect(await C.users.countDocuments(personMatch(q)), q).toBe(1);
  for (const q of ["nobody", "VC98765"]) expect(await C.users.countDocuments(personMatch(q)), q).toBe(0);
});

it("tells customers once that their order is on its way, and uses a returning partner's new name", async () => {
  const order = async (status: string) => {
    const _id = new ObjectId();
    await C.orders.insertOne({ _id, userId: "u1", idempotencyKey: String(_id), number: String(_id), items: [], status, delivery: { batchId: null, attempts: [] }, timeline: [], createdAt: new Date() } as never);
    return _id;
  };
  const temp = (name: string) => ({ type: "temporary" as const, name, phone: "9822222222", accessHours: 4 });
  const [a, b] = [await order("ready_for_dispatch"), await order("ready_for_dispatch")];
  const { batch } = await createBatch(admin, { orderIds: [String(a), String(b)], partner: temp("Ravi") });
  await C.orders.updateOne({ _id: b }, { $set: { status: "cancelled" } });
  const ravi = { id: batch.partnerId, role: "delivery", partnerType: "temporary", activeBatchId: String(batch._id), accessExpiresAt: new Date(Date.now() + 3600_000) };
  expect((await pickUpBatch(ravi as never, String(batch._id))).map(String)).toEqual([String(a)]);
  expect(await pickUpBatch(ravi as never, String(batch._id))).toEqual([]);

  await C.deliveryBatches.updateOne({ _id: batch._id }, { $set: { status: "completed" } });
  const again = await createBatch(admin, { orderIds: [String(await order("ready_for_dispatch"))], partner: temp("Ravi Kumar") });
  expect(again.batch.partnerName).toBe("Ravi Kumar");
});
