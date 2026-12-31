import { ObjectId, type Filter } from "mongodb";
import { fmtDate } from "@/components/ui";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import type { AuditDoc } from "@/lib/types";
import { escapeRegex, personMatch } from "./core";

/** The activity log in the shop's words. tests/activity-log.test.ts fails when a new action has none. */
export const AUDIT_WORDS: Record<string, string> = {
  "alert.resolve": "Cleared an alert",
  "brand.create": "Added a brand",
  "brand.update": "Changed a brand",
  "category.create": "Added a category",
  "category.update": "Changed a category",
  "content.publish": "Published a page",
  "coupon.create": "Added a coupon",
  "coupon.update": "Changed a coupon",
  "customer.view": "Opened a customer’s details",
  "delivery.batch.create": "Gave orders to a delivery partner",
  "delivery.batch.revoke": "Took a delivery batch back",
  "delivery.batch.take": "Took a delivery over",
  "delivery.delivered": "Delivered an order",
  "delivery.failed": "Couldn’t deliver an order",
  "delivery.invite.reissue": "Made a new delivery link",
  "file.view": "Opened a payment screenshot",
  "order.cancel": "Cancelled an order",
  "order.confirm": "Accepted an order",
  "order.packing": "Started packing an order",
  "order.ready": "Marked an order ready to go out",
  "order.reschedule": "Moved an order to another day",
  "order.substitution.propose": "Offered a replacement item",
  "order.substitution.withdraw": "Took back a suggested change",
  "payment.clarify": "Asked the customer about a payment",
  "payment.handover": "Handed cash over to the shop",
  "payment.handover.count": "Counted a cash handover",
  "payment.handover.resolve": "Settled a cash difference",
  "payment.reconcile": "Settled delivery collections",
  "payment.verify": "Confirmed a UPI payment",
  "payment.void": "Marked a payment as not received",
  "policy.draft": "Saved a page draft",
  "price.change": "Changed a price",
  "product.create": "Added a product",
  "product.delete": "Deleted a product",
  "product.images": "Changed a product’s photos",
  "product.update": "Changed a product",
  "product.video.add": "Added a product video",
  "product.video.remove": "Removed a product video",
  "redirect.delete": "Removed a web address redirect",
  "redirect.save": "Saved a web address redirect",
  "refund.complete": "Completed a refund",
  "refund.initiate": "Started a refund",
  "report.export": "Downloaded a report",
  "restock.notified": "Told customers a product is back",
  "review.approved": "Published a review",
  "review.rejected": "Rejected a review",
  "settings.update": "Changed the shop settings",
  "shop.pause": "Paused the shop",
  "shop.reopen": "Opened the shop again",
  "stock.adjust": "Corrected a stock count",
  "stock.damaged": "Marked stock as damaged",
  "stock.disposed": "Threw stock away",
  "stock.expired": "Marked stock as expired",
  "stock.receive": "Added stock",
  "stock.returned": "Marked stock as returned",
  "stock.sellable": "Put stock back on sale",
  "stock.sheet": "Updated stock from a spreadsheet",
  "storefront.draft": "Saved a home page draft",
  "support.ack": "Acknowledged a request",
  "support.resolve": "Resolved a request",
  "team.create": "Added someone to the team",
  "team.role": "Changed someone’s role",
  "user.delete": "Deleted an account",
  "user.disable": "Paused someone’s sign-in",
  "user.enable": "Let someone sign in again",
  "variant.create": "Added a pack size",
  "variant.delete": "Deleted a pack size",
  "variant.update": "Changed a pack size",
};

export const AUDIT_GROUPS: [key: string, label: string, actions: RegExp | null][] = [
  ["all", "All", null],
  ["products", "Products & prices", /^(product|variant|price|category|brand)\./],
  ["stock", "Stock", /^(stock|restock)\./],
  ["order", "Orders", /^order\./],
  ["payment", "Payments & refunds", /^(payment|refund)\./],
  ["delivery", "Delivery", /^delivery\./],
  ["users", "People & requests", /^(user|team|customer|support|review|file)\./],
  ["settings", "Settings & pages", /^(settings|shop|content|policy|storefront|redirect|coupon|alert|report)\./],
];

const LABELS: Record<string, string> = { mrpPaise: "MRP", pricePaise: "Selling price", gstin: "GSTIN", vpa: "UPI ID", fssaiLicence: "FSSAI licence", hsn: "HSN", seo: "Google text", kind: "Type" };
const fieldName = (key: string) => {
  const words = key.replace(/(Paise|Id)$/, "").replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase();
  return LABELS[key] ?? words[0].toUpperCase() + words.slice(1);
};
const HIDDEN = new Set(["_id", "id", "createdAt", "updatedAt", "searchText"]);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof ObjectId);

/** One value as a person would say it. `names` turns ids into what they stand for. */
function say(key: string, v: unknown, names: Map<string, string>): string {
  if (v === undefined || v === null || v === "") return "empty";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") return key.endsWith("Paise") ? rupees(v) : v.toLocaleString("en-IN");
  if (v instanceof Date) return fmtDate(v);
  if (v instanceof ObjectId) return names.get(String(v)) ?? "something since removed";
  if (Array.isArray(v)) return key === "images" || key === "labelImages" ? `${v.length} photo${v.length === 1 ? "" : "s"}` : v.length ? v.map((x) => (isRecord(x) ? String(x.title ?? x.label ?? x.name ?? ([names.get(String(x.categoryId)), x.subcategory].filter(Boolean).join(" · ") || "an entry")) : say(key, x, names))).join(", ") : "none";
  const s = String(v);
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}

/** The fields that differ between two versions of a record, in plain words. */
export function auditChanges(before: unknown, after: unknown, names = new Map<string, string>(), under = ""): { label: string; from: string; to: string }[] {
  if (!isRecord(before) || !isRecord(after)) return [];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((k) => {
    const [b, a] = [before[k], after[k]];
    if (HIDDEN.has(k)) return [];
    const label = under ? `${under}: ${fieldName(k).toLowerCase()}` : fieldName(k);
    if (isRecord(b) || isRecord(a)) return auditChanges(b ?? {}, a ?? {}, names, label);
    const [from, to] = [say(k, b, names), say(k, a, names)];
    return from === to ? (JSON.stringify(b ?? null) === JSON.stringify(a ?? null) || from === "empty" || from === "none" ? [] : [{ label, from: "", to: "changed" }]) : [{ label, from, to }];
  });
}

const oid = (s: string) => new ObjectId(s);
const ids = (s?: string) => (s ?? "").split(",").filter(ObjectId.isValid);

/** Finds by what happened, by whom, the person, the order number, the product or a word in the note. */
async function matching(q: string): Promise<Filter<AuditDoc>> {
  const rx = new RegExp(escapeRegex(q), "i");
  const only = { projection: { _id: 1 } } as const;
  const [users, orders, products] = await Promise.all([
    C.users.find(personMatch(q), only).limit(50).toArray(),
    /^#?\w*\d/.test(q) ? C.orders.find({ number: new RegExp(escapeRegex(q.replace(/^#/, "")), "i") }, only).limit(50).toArray() : [],
    C.products.find({ searchText: new RegExp(escapeRegex(q.toLowerCase())) }, only).limit(200).toArray(),
  ]);
  const variants = await C.variants.find({ productId: { $in: products.map((p) => p._id) } }, only).toArray();
  const people = users.map((u) => String(u._id));
  const orderIds = orders.map((o) => String(o._id));
  return {
    $or: [
      { summary: rx },
      { action: { $in: Object.keys(AUDIT_WORDS).filter((k) => rx.test(AUDIT_WORDS[k])) } },
      { actorId: { $in: people } },
      { entityId: { $in: [...people, ...[...products, ...variants].map((x) => String(x._id))] } },
      ...(orderIds.length ? [{ entityId: new RegExp(orderIds.join("|")) }] : []), // several orders settled at once are kept in one line
    ],
  };
}

export type AuditRow = { id: string; at: Date; what: string; who: { name: string; href?: string }; on: { name: string; href?: string }[]; note?: string; changes: { label: string; from: string; to: string }[]; lines: string[] };

export async function auditTrail({ group, q, limit }: { group: string; q: string; limit: number }): Promise<{ rows: AuditRow[]; total: number }> {
  const actions = AUDIT_GROUPS.find(([k]) => k === group)?.[2];
  const filter: Filter<AuditDoc> = { ...(actions ? { action: actions } : {}), ...(q ? { $and: [await matching(q)] } : {}) };
  const [rows, total] = await Promise.all([C.audit.find(filter).sort({ at: -1 }).limit(limit).toArray(), C.audit.countDocuments(filter)]);
  const of = (entity: string) => [...new Set(rows.filter((r) => r.entity === entity).flatMap((r) => ids(r.entityId)))].map(oid);
  const people = [...new Set(rows.flatMap((r) => [...ids(r.actorId), ...(r.entity === "user" ? ids(r.entityId) : [])]))].map(oid);
  const name1 = { projection: { name: 1 } } as const;
  const [users, orders, variants, runs, lots, handovers, categories, brands] = await Promise.all([
    C.users.find({ _id: { $in: people } }, name1).toArray(),
    C.orders.find({ _id: { $in: of("order") } }, { projection: { number: 1 } }).toArray(),
    C.variants.find({ _id: { $in: of("variant") } }, { projection: { label: 1, productId: 1 } }).toArray(),
    C.deliveryBatches.find({ _id: { $in: of("batch") } }, { projection: { code: 1 } }).toArray(),
    C.batches.find({ _id: { $in: of("batch") } }, { projection: { batchNo: 1, variantId: 1 } }).toArray(),
    C.cashHandovers.find({ _id: { $in: of("handover") } }, { projection: { partnerId: 1, partnerName: 1 } }).toArray(),
    C.categories.find({}, name1).toArray(),
    C.brands.find({}, name1).toArray(),
  ]);
  const products = await C.products.find({ _id: { $in: [...of("product"), ...variants.map((v) => v.productId)] } }, name1).toArray();
  const names = new Map([...categories, ...brands].map((x) => [String(x._id), x.name]));
  const productName = new Map(products.map((p) => [String(p._id), p.name]));
  const links = new Map<string, { name: string; href?: string }>([
    ...users.map((u) => [`user${u._id}`, { name: u.name, href: `/admin/customers/${u._id}` }] as const),
    ...orders.map((o) => [`order${o._id}`, { name: `#${o.number}`, href: `/admin/orders/${o._id}` }] as const),
    ...products.map((p) => [`product${p._id}`, { name: p.name, href: `/admin/products/${p._id}` }] as const),
    ...variants.map((v) => [`variant${v._id}`, { name: `${productName.get(String(v.productId)) ?? "Product"} ${v.label}`, href: `/admin/inventory/${v._id}` }] as const),
    ...runs.map((b) => [`batch${b._id}`, { name: b.code, href: `/admin/delivery/${b._id}` }] as const),
    ...lots.map((b) => [`batch${b._id}`, { name: `Batch ${b.batchNo}`, href: `/admin/inventory/${b.variantId}` }] as const),
    ...handovers.map((h) => [`handover${h._id}`, { name: h.partnerName, href: `/admin/delivery/partners/${h.partnerId}` }] as const),
  ]);
  const pages: Record<string, string> = { category: "/admin/categories", brand: "/admin/brands", coupon: "/admin/coupons", review: "/admin/reviews", support: "/admin/support", settings: "/admin/settings", report: "/admin/reports" };
  return {
    total,
    rows: rows.map((r) => ({
      id: String(r._id),
      at: r.at,
      what: AUDIT_WORDS[r.action] ?? r.action,
      who: r.actorRole === "system" ? { name: "The shop, by itself" } : (links.get(`user${r.actorId}`) ?? { name: "Deleted account" }),
      on: ids(r.entityId).length
        ? ids(r.entityId).flatMap((id) => links.get(`${r.entity}${id}`) ?? (pages[r.entity] ? { name: names.get(id) ?? "Open the list", href: pages[r.entity] } : []))
        : r.entityId && r.entity !== "alert"
          ? [{ name: r.entity === "settings" ? "Settings" : r.entityId, href: pages[r.entity] ?? (r.entity === "content" ? (r.entityId === "storefront" ? "/admin/storefront" : "/admin/content") : undefined) }]
          : [],
      note: r.summary,
      changes: auditChanges(r.before, r.after, names),
      lines: Array.isArray(r.after) ? r.after.filter((x) => typeof x === "string") : [],
    })),
  };
}
