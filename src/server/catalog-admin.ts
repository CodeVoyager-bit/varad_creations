import { ObjectId, type ClientSession } from "mongodb";
import { C, withTxn } from "@/lib/db";
import type { BrandDoc, CategoryDoc, FoodInfo, NonFoodInfo, ProductDoc, VariantDoc } from "@/lib/types";
import { AppError, audit, slugify, type Actor, randomToken } from "./core";
import { removePublicFile, savePublicImage, savePublicVideo, VIDEOS_ON } from "./storage";
import { receiveStock } from "./inventory";

async function uniqueSlug(col: "products" | "brands" | "categories", wanted: string, selfId?: ObjectId) {
  const base = slugify(wanted) || "item";
  for (let i = 0; i < 50; i++) {
    const slug = i ? `${base}-${i + 1}` : base;
    const clash = await (C[col] as unknown as import("mongodb").Collection<{ slug: string }>).findOne({ slug, ...(selfId ? { _id: { $ne: selfId } } : {}) });
    if (!clash) return slug;
  }
  throw new AppError("Could not create a unique URL slug.");
}

/** Old URLs keep working: a renamed slug leaves a permanent redirect behind. */
async function recordSlugChange(prefix: "p" | "b" | "c", from: string, to: string) {
  if (from === to) return;
  await C.redirects.updateMany({ to: `/${prefix}/${from}` }, { $set: { to: `/${prefix}/${to}` } });
  await C.redirects.deleteOne({ from: `/${prefix}/${to}` });
  await C.redirects.updateOne({ from: `/${prefix}/${from}` }, { $set: { to: `/${prefix}/${to}`, createdAt: new Date() } }, { upsert: true });
}

export async function saveCategory(actor: Actor, i: { id?: string; name: string; slug?: string; description?: string; kind: "food" | "nonfood"; visible: boolean; sortOrder: number; image?: string; seo?: { title?: string; description?: string } }) {
  if (!i.name.trim()) throw new AppError("Name is required.");
  const id = i.id ? new ObjectId(i.id) : new ObjectId();
  const before = i.id ? await C.categories.findOne({ _id: id }) : null;
  const slug = await uniqueSlug("categories", i.slug || i.name, id);
  const doc: Partial<CategoryDoc> = { name: i.name.trim(), slug, description: i.description, kind: i.kind, visible: i.visible, sortOrder: i.sortOrder, seo: i.seo, updatedAt: new Date(), ...(i.image ? { image: i.image } : {}) };
  await C.categories.updateOne({ _id: id }, { $set: doc, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  if (before) await recordSlugChange("c", before.slug, slug);
  await audit(actor, before ? "category.update" : "category.create", "category", id.toHexString(), i.name, before, doc);
  return id.toHexString();
}

export async function saveBrand(actor: Actor, i: { id?: string; name: string; slug?: string; description?: string; visible: boolean; sortOrder: number; logo?: string; seo?: { title?: string; description?: string } }) {
  if (!i.name.trim()) throw new AppError("Name is required.");
  const id = i.id ? new ObjectId(i.id) : new ObjectId();
  const before = i.id ? await C.brands.findOne({ _id: id }) : null;
  const slug = await uniqueSlug("brands", i.slug || i.name, id);
  const doc: Partial<BrandDoc> = { name: i.name.trim(), slug, description: i.description, visible: i.visible, sortOrder: i.sortOrder, seo: i.seo, updatedAt: new Date(), ...(i.logo ? { logo: i.logo } : {}) };
  await C.brands.updateOne({ _id: id }, { $set: doc, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  if (before) await recordSlugChange("b", before.slug, slug);
  await audit(actor, before ? "brand.update" : "brand.create", "brand", id.toHexString(), i.name, before, doc);
  return id.toHexString();
}

export interface ProductInput {
  id?: string;
  name: string;
  slug?: string;
  brandId: string;
  categoryId: string;
  /** left out = as it was */
  subcategory?: string;
  /** other places to show it; left out = as it was */
  alsoIn?: { categoryId: string; subcategory: string }[];
  kind: "food" | "nonfood";
  description: string;
  status: ProductDoc["status"];
  featured: boolean;
  bestseller: boolean;
  tags: string[];
  attributes: { label: string; value: string }[];
  food?: FoodInfo;
  nonFood?: NonFoodInfo;
  seo?: { title?: string; description?: string };
}

export async function saveProduct(actor: Actor, i: ProductInput) {
  if (!i.name.trim()) throw new AppError("Product name is required.");
  const [brand, cat] = [i.brandId, i.categoryId].every((x) => ObjectId.isValid(x)) ? await Promise.all([C.brands.findOne({ _id: new ObjectId(i.brandId) }), C.categories.findOne({ _id: new ObjectId(i.categoryId) })]) : [];
  if (!brand || !cat) throw new AppError("Choose a brand and category.");
  const id = i.id ? new ObjectId(i.id) : new ObjectId();
  const before = i.id ? await C.products.findOne({ _id: id }) : null;
  if (i.id && !before) throw new AppError("This product was deleted."); // an old tab must not bring it back
  const wanted = i.alsoIn?.filter((a) => ObjectId.isValid(a.categoryId)).slice(0, 20);
  const there = wanted?.length ? await C.categories.distinct("_id", { _id: { $in: wanted.map((a) => new ObjectId(a.categoryId)) } }) : [];
  const also = wanted?.filter((a) => there.some((x) => x.equals(a.categoryId))).map((a) => ({ categoryId: new ObjectId(a.categoryId), subcategory: a.subcategory.trim().slice(0, 30) }));
  const slug = await uniqueSlug("products", i.slug || `${brand.name} ${i.name}`, id);
  const doc: Partial<ProductDoc> = {
    name: i.name.trim(),
    slug,
    brandId: brand._id,
    categoryId: cat._id,
    ...(i.subcategory !== undefined && { subcategory: i.subcategory.trim().slice(0, 30) }),
    ...(also && { alsoIn: also }),
    kind: i.kind,
    description: i.description,
    status: i.status,
    featured: i.featured,
    bestseller: i.bestseller,
    tags: i.tags,
    attributes: i.attributes,
    food: i.kind === "food" ? i.food : undefined,
    nonFood: i.kind === "nonfood" ? i.nonFood : undefined,
    seo: i.seo,
    searchText: `${i.name} ${brand.name} ${cat.name} ${i.tags.join(" ")}`.toLowerCase(),
    updatedAt: new Date(),
  };
  await C.products.updateOne({ _id: id }, { $set: doc, $setOnInsert: { createdAt: new Date(), images: [], labelImages: [] } }, { upsert: true });
  if (before) await recordSlugChange("p", before.slug, slug);
  await audit(actor, before ? "product.update" : "product.create", "product", id.toHexString(), i.name, before && { ...before, searchText: undefined }, doc);
  return id.toHexString();
}

export const MAX_PHOTOS = 12;

export async function setProductImages(actor: Actor, id: string, field: "images" | "labelImages", urls: string[]) {
  await C.products.updateOne({ _id: new ObjectId(id) }, { $set: { [field]: urls.slice(0, MAX_PHOTOS), updatedAt: new Date() } });
  await audit(actor, "product.images", "product", id, `${field}: ${urls.length}`);
}

/**
 * Any order ever, also one cancelled or changed since: each left a stock line with its number.
 * A replacement the customer hasn't answered yet counts too.
 */
export async function everOrdered(packs: ObjectId[], session?: ClientSession) {
  const pack = { $in: packs };
  return (
    !!(await C.movements.findOne({ variantId: pack, orderId: { $exists: true } }, { session })) ||
    !!(await C.orders.findOne({ status: { $in: ["confirmed", "packing"] }, "substitution.status": "pending", "substitution.items.variantId": pack }, { session, projection: { _id: 1 } }))
  );
}

/**
 * For good, with its packs, stock and files; only while nobody has ordered it. An order placed at the same
 * moment writes to the same pack, so MongoDB lets one of the two through and the other starts again and sees it.
 */
export async function deleteProduct(actor: Actor, id: string) {
  const _id = ObjectId.isValid(id) ? new ObjectId(id) : null;
  const { p, packs } = await withTxn(async (session) => {
    const p = _id && (await C.products.findOne({ _id }, { session }));
    if (!p) throw new AppError("This product was already deleted.");
    const packs = await C.variants.find({ productId: p._id }, { session }).toArray();
    const ids = packs.map((v) => v._id);
    if (await everOrdered(ids, session)) throw new AppError("Customers have ordered this product, so it stays on record. Set it to Discontinued or Draft instead.");
    // taken off the coupon's list, an empty list would mean "every product"
    const coupon = await C.coupons.findOne({ eligibleProductIds: p._id }, { session, projection: { code: 1 } });
    if (coupon) throw new AppError(`Coupon ${coupon.code} is set for this product. Change that coupon first, then delete the product.`);
    const ofPacks = { variantId: { $in: ids } };
    await C.batches.deleteMany(ofPacks, { session });
    await C.movements.deleteMany(ofPacks, { session });
    await C.priceHistory.deleteMany(ofPacks, { session });
    await C.restockRequests.deleteMany(ofPacks, { session });
    await C.variants.deleteMany({ _id: { $in: ids } }, { session });
    await C.products.deleteOne({ _id: p._id }, { session });
    return { p, packs };
  });
  await audit(actor, "product.delete", "product", id, p.name, { ...p, searchText: undefined, packs });
  await Promise.all([...p.images, ...p.labelImages, ...(p.videos ?? []).flatMap((v) => [v.src, v.poster])].map(removePublicFile));
}

/** One pack size with its stock, while nobody has ordered it. A product keeps at least one. */
export async function deleteVariant(actor: Actor, id: string) {
  const _id = ObjectId.isValid(id) ? new ObjectId(id) : null;
  const v = await withTxn(async (session) => {
    const v = _id && (await C.variants.findOne({ _id }, { session }));
    if (!v) throw new AppError("This pack size was already deleted.");
    // writing to the product makes two packs deleted at once take turns, so they can't both be "not the last"
    await C.products.updateOne({ _id: v.productId }, { $set: { updatedAt: new Date() } }, { session });
    if ((await C.variants.countDocuments({ productId: v.productId }, { session })) < 2) throw new AppError("This is the only pack size. Delete the product instead, or add another size first.");
    if (await everOrdered([v._id], session)) throw new AppError("Customers have ordered this pack, so it stays on record. Untick “Sell this pack” instead.");
    const ofPack = { variantId: v._id };
    await C.batches.deleteMany(ofPack, { session });
    await C.movements.deleteMany(ofPack, { session });
    await C.priceHistory.deleteMany(ofPack, { session });
    await C.restockRequests.deleteMany(ofPack, { session });
    await C.variants.deleteOne({ _id: v._id }, { session });
    return v;
  });
  await audit(actor, "variant.delete", "variant", id, v.label, v);
}

export const MAX_VIDEOS = 3;

/** A video after the product's photos, with a still from it as its preview. Needs a photo first: a product never opens on a video. */
export async function addProductVideo(actor: Actor, id: string, file: File, poster: File) {
  if (!VIDEOS_ON) throw new AppError("Videos need the shop to run on its own server.");
  const p = ObjectId.isValid(id) ? await C.products.findOne({ _id: new ObjectId(id) }, { projection: { images: 1, videos: 1 } }) : null;
  if (!p) throw new AppError("Product not found.");
  if (!p.images.length) throw new AppError("Add a photo first. Videos come after the photos.");
  const full = new AppError(`A product can have ${MAX_VIDEOS} videos. Remove one first.`);
  if ((p.videos?.length ?? 0) >= MAX_VIDEOS) throw full;
  const src = await savePublicVideo(file);
  const video = { src, poster: await savePublicImage(poster, "banners").catch(async (e) => (await removePublicFile(src), Promise.reject(e))) };
  // the limit is checked again as it joins, in case two uploads crossed
  const r = await C.products.updateOne({ _id: p._id, [`videos.${MAX_VIDEOS - 1}`]: { $exists: false } }, { $push: { videos: video }, $set: { updatedAt: new Date() } });
  if (!r.modifiedCount) {
    await Promise.all([removePublicFile(video.src), removePublicFile(video.poster)]);
    throw full;
  }
  await audit(actor, "product.video.add", "product", id);
  return video;
}

export async function removeProductVideo(actor: Actor, id: string, src: string) {
  const p = await C.products.findOneAndUpdate({ _id: new ObjectId(id), "videos.src": src }, { $pull: { videos: { src } }, $set: { updatedAt: new Date() } });
  const video = p?.videos?.find((v) => v.src === src);
  if (!video) throw new AppError("That video was already removed.");
  await Promise.all([removePublicFile(video.src), removePublicFile(video.poster)]);
  await audit(actor, "product.video.remove", "product", id);
}

export interface VariantInput {
  id?: string;
  productId: string;
  label: string;
  sku: string;
  netQty?: number;
  netUnit?: VariantDoc["netUnit"];
  mrpPaise: number;
  pricePaise: number;
  lowStockThreshold: number;
  active: boolean;
  sortOrder: number;
}

export async function saveVariant(actor: Actor, i: VariantInput) {
  if (!i.label.trim() || !i.sku.trim()) throw new AppError("Pack size label and SKU are required.");
  if (!Number.isInteger(i.mrpPaise) || !Number.isInteger(i.pricePaise) || i.pricePaise <= 0) throw new AppError("Enter valid prices.");
  if (i.netQty !== undefined && !(i.netQty > 0 && Number.isFinite(i.netQty))) throw new AppError("Enter the pack size as a number, for example 250.");
  // Legal Metrology: never sell a pre-packaged commodity above its MRP
  if (i.pricePaise > i.mrpPaise) throw new AppError("Selling price can't be higher than the MRP printed on the pack.");
  if (!(await C.products.findOne({ _id: new ObjectId(i.productId) }, { projection: { _id: 1 } }))) throw new AppError("This product was deleted.");
  const id = i.id ? new ObjectId(i.id) : new ObjectId();
  const before = i.id ? await C.variants.findOne({ _id: id }) : null;
  if (await C.variants.findOne({ sku: i.sku.trim(), _id: { $ne: id } })) throw new AppError("Another pack size already uses this SKU.");
  const set = {
    productId: new ObjectId(i.productId),
    label: i.label.trim(),
    sku: i.sku.trim(),
    netQty: i.netQty,
    netUnit: i.netUnit,
    mrpPaise: i.mrpPaise,
    pricePaise: i.pricePaise,
    lowStockThreshold: i.lowStockThreshold,
    active: i.active,
    sortOrder: i.sortOrder,
    updatedAt: new Date(),
  };
  // stock counters are never set from a form; they only move through inventory operations
  await C.variants.updateOne({ _id: id }, { $set: set, $setOnInsert: { available: 0, reserved: 0, createdAt: new Date() } }, { upsert: true });
  if (!before || before.pricePaise !== i.pricePaise) await C.priceHistory.insertOne({ variantId: id, pricePaise: i.pricePaise, at: new Date() });
  if (before && (before.pricePaise !== i.pricePaise || before.mrpPaise !== i.mrpPaise))
    await audit(actor, "price.change", "variant", id.toHexString(), `${before.label}: ₹${before.pricePaise / 100} → ₹${i.pricePaise / 100} (MRP ₹${before.mrpPaise / 100} → ₹${i.mrpPaise / 100})`, { pricePaise: before.pricePaise, mrpPaise: before.mrpPaise }, { pricePaise: i.pricePaise, mrpPaise: i.mrpPaise });
  else await audit(actor, before ? "variant.update" : "variant.create", "variant", id.toHexString(), i.label);
  return id.toHexString();
}

/** A stock code nobody has to think about: readable, and unique by its random tail. */
export const autoSku = (...parts: string[]) => `${slugify(parts.join(" ")).slice(0, 24)}-${randomToken(4).replace(/[^a-z0-9]/gi, "").slice(0, 4)}`.toUpperCase();

export interface QuickProductInput {
  name: string;
  brandId?: string;
  newBrand?: string;
  categoryId?: string;
  newCategory?: string;
  netQty: number;
  netUnit: NonNullable<VariantDoc["netUnit"]>;
  mrpPaise: number;
  pricePaise: number;
  qty: number;
  batchNo?: string;
  expiryDate?: Date;
  publish: boolean;
  photo?: File;
}

/** Reuses a brand or category typed again as "new", whatever its capitals. */
const byName = <T extends { name: string }>(list: T[], name: string) => list.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());

/**
 * Add a product in one go: brand and category (new ones if typed), photo, pack size, price and
 * opening stock. Everything is checked before anything is written, and it goes on sale last.
 */
export async function quickAddProduct(actor: Actor, i: QuickProductInput) {
  if (!i.name.trim()) throw new AppError("Enter the product name.");
  const [brands, cats] = await Promise.all([C.brands.find({}).toArray(), C.categories.find({}).toArray()]);
  const brand = i.newBrand?.trim() ? byName(brands, i.newBrand) : brands.find((b) => b._id.toHexString() === i.brandId);
  const cat = i.newCategory?.trim() ? byName(cats, i.newCategory) : cats.find((c) => c._id.toHexString() === i.categoryId);
  if (!brand && !i.newBrand?.trim()) throw new AppError("Choose a brand, or type a new one.");
  if (!cat && !i.newCategory?.trim()) throw new AppError("Choose a category, or type a new one.");
  if (!(i.netQty > 0)) throw new AppError("Enter the pack size, for example 250 g.");
  if (!(i.mrpPaise > 0)) throw new AppError("Enter the MRP printed on the pack.");
  if (!(i.pricePaise > 0) || i.pricePaise > i.mrpPaise) throw new AppError("Selling price can't be higher than the MRP printed on the pack.");
  if (!Number.isInteger(i.qty) || i.qty < 0) throw new AppError("Stock must be a whole number of packs.");
  const kind = cat?.kind ?? "food";
  if (i.qty && kind === "food" && !i.expiryDate) throw new AppError("Add the expiry (best before) date printed on the pack.");
  if (i.expiryDate && i.expiryDate < new Date()) throw new AppError("That expiry date has already passed.");
  const image = i.photo?.size ? await savePublicImage(i.photo, "products") : undefined;

  const brandId = brand?._id.toHexString() ?? (await saveBrand(actor, { name: i.newBrand!, visible: true, sortOrder: brands.length }));
  const categoryId = cat?._id.toHexString() ?? (await saveCategory(actor, { name: i.newCategory!, kind: "food", visible: true, sortOrder: cats.length }));
  const productId = await saveProduct(actor, { name: i.name, brandId, categoryId, kind, description: "", status: "draft", featured: false, bestseller: false, tags: [], attributes: [] });
  const label = `${i.netQty} ${i.netUnit}`;
  const variantId = await saveVariant(actor, {
    productId,
    label,
    sku: autoSku(brand?.name ?? i.newBrand!, i.name, label),
    netQty: i.netQty,
    netUnit: i.netUnit,
    mrpPaise: i.mrpPaise,
    pricePaise: i.pricePaise,
    lowStockThreshold: 5,
    active: true,
    sortOrder: 0,
  });
  if (image) await setProductImages(actor, productId, "images", [image]);
  if (i.qty) await receiveStock(actor, { variantId, qty: i.qty, batchNo: i.batchNo ?? "", expiryDate: i.expiryDate });
  if (i.publish) await C.products.updateOne({ _id: new ObjectId(productId) }, { $set: { status: "active", updatedAt: new Date() } });
  return productId;
}

export async function saveRedirect(actor: Actor, from: string, to: string) {
  const clean = (s: string) => "/" + s.trim().replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "");
  const f = clean(from);
  const t = clean(to);
  if (f === t || f === "/") throw new AppError("Invalid redirect.");
  await C.redirects.updateOne({ from: f }, { $set: { to: t, createdAt: new Date() } }, { upsert: true });
  await audit(actor, "redirect.save", "redirect", f, `${f} → ${t}`);
}
