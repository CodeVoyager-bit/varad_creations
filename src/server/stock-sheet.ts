import { ObjectId, type ClientSession } from "mongodb";
import { C, withTxn } from "@/lib/db";
import { toIstInput } from "@/lib/ist";
import { AppError, audit, type Actor } from "./core";
import { move } from "./inventory";
import { toCsv } from "./reports";

/**
 * A stock count as a spreadsheet: one row per batch, every pack in the shop. For each pack with a
 * count, the sheet's rows replace that pack's sellable batches; packs without a count are left alone,
 * so a sheet that has been lying around for a day can't undo the day's sales. Damaged, expired and
 * returned units are not on the sheet.
 */
const COLUMNS = ["sku", "brand", "product", "pack", "now", "count", "batch_no", "expiry_date"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EXAMPLE = "31-Mar-2027";

/** 31-Mar-2027: the month in letters survives Excel's day/month swapping in every language setting. */
function writeDay(d?: Date) {
  if (!d) return "";
  const [y, m, day] = toIstInput(d).slice(0, 10).split("-");
  return `${day}-${MONTHS[+m - 1]}-${y}`;
}

/** Reads 31-Mar-2027, 31/03/2027, 31-3-27 (day first, as in India) and 2027-03-31. Null when it's no real date. */
export function readDay(text: string): Date | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const local = /^(\d{1,2})[-/. ](\d{1,2}|[a-z]{3,9})[-/. ](\d{4}|\d{2})$/i.exec(t);
  if (!iso && !local) return null;
  const [y, m, d] = iso ? iso.slice(1) : local!.slice(1).reverse();
  const month = /\d/.test(m) ? +m : MONTHS.findIndex((x) => m.toLowerCase().startsWith(x.toLowerCase())) + 1;
  const out = new Date(Date.UTC(y.length === 2 ? 2000 + +y : +y, month - 1, +d));
  return out.getUTCMonth() === month - 1 && out.getUTCDate() === +d ? out : null;
}

/** Commas, "quoted, ""cells""", either line ending and the mark Excel puts at the start. Blank rows are dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of text.replace(/^\uFEFF/, "").matchAll(/(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r?\n|\r|$)/g)) {
    // the ' that toCsv puts before = + - @ is taken off again
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? plain).trim().replace(/^'(?=[=+\-@])/, ""));
    if (end !== ",") rows.push([]);
  }
  return rows.filter((r) => r.some(Boolean));
}

export async function stockSheet() {
  const [variants, products, brands, batches] = await Promise.all([
    C.variants.find({}, { projection: { sku: 1, label: 1, productId: 1, sortOrder: 1, available: 1, reserved: 1 } }).toArray(),
    C.products.find({}, { projection: { name: 1, brandId: 1 } }).toArray(),
    C.brands.find({}, { projection: { name: 1 } }).toArray(),
    C.batches.find({ status: "sellable", qty: { $gt: 0 } }).sort({ expiryDate: 1 }).toArray(),
  ]);
  const product = new Map(products.map((p) => [String(p._id), p]));
  const brand = new Map(brands.map((b) => [String(b._id), b.name]));
  const rows = variants
    .map((v) => ({ v, name: product.get(String(v.productId))?.name ?? "", brand: brand.get(String(product.get(String(v.productId))?.brandId)) ?? "" }))
    .sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name) || a.v.sortOrder - b.v.sortOrder)
    .flatMap(({ v, name, brand }) => {
      const own = batches.filter((b) => b.variantId.equals(v._id));
      const first = [v.sku, brand, name, v.label];
      if (!own.length) return [[...first, v.available + v.reserved, "", "", ""]];
      // the catalogue import's opening stock was invented: leave its batch and date for someone to read off the pack
      return own.map((b) => [...first, b.qty, "", ...(b.batchNo.startsWith("SAMPLE-") ? ["", ""] : [b.batchNo, writeDay(b.expiryDate)])]);
    });
  return "\uFEFF" + toCsv([COLUMNS, ...rows]);
}

type SheetBatch = { qty: number; batchNo: string; expiryDate?: string };
type Counted<O> = { sku: string; name: string; outcome: O; variantId: string; reserved: number; from: number; to: number; batches: SheetBatch[] };
export type SheetPack = { sku: string; name: string; outcome: "error"; error: string } | Counted<"same"> | Counted<"change">;

/** What the sheet would do, pack by pack, without changing anything. Packs without a count are left out. */
export async function planStockSheet(text: string, s?: ClientSession): Promise<SheetPack[]> {
  if (text.startsWith("PK\u0003")) throw new AppError("That’s an Excel file. In Excel choose File → Save As → CSV, then upload the CSV file.");
  if (text.length > 300_000) throw new AppError("That file is too big for a stock sheet.");
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const [sku, count, batchNo, expiry] = ["sku", "count", "batch_no", "expiry_date"].map((n) => names.indexOf(n));
  if (Math.min(sku, count, batchNo, expiry) < 0) throw new AppError("This isn’t the stock sheet: it needs the columns sku, count, batch_no and expiry_date. Download a new sheet and fill that in.");

  const groups = new Map<string, string[][]>();
  for (const r of rows) groups.set(r[sku] ?? "", [...(groups.get(r[sku] ?? "") ?? []), r]);
  const counted = [...groups].filter(([, rs]) => rs.some((r) => r[count]));
  if (!counted.length) throw new AppError("No counts are filled in yet. Type how many packs are on the shelf in the count column.");

  // one after another: a transaction runs one operation at a time
  const variants = await C.variants.find({ sku: { $in: counted.map(([k]) => k) } }, { session: s }).toArray();
  const products = await C.products.find({ _id: { $in: variants.map((v) => v.productId) } }, { session: s, projection: { name: 1, kind: 1 } }).toArray();
  const current = await C.batches.find({ variantId: { $in: variants.map((v) => v._id) }, status: "sellable", qty: { $gt: 0 } }, { session: s }).toArray();
  const now = new Date();

  return counted.map(([code, rs]): SheetPack => {
    const v = variants.find((x) => x.sku === code);
    const p = products.find((x) => v && x._id.equals(v.productId));
    const name = v ? `${p?.name ?? "?"} · ${v.label}` : code || "Row without a sku";
    const bad = (error: string): SheetPack => ({ sku: code, name, outcome: "error", error });
    if (!v) return bad("No pack in the shop has this sku. Copy the sku from a new sheet.");

    const batches: SheetBatch[] = [];
    for (const r of rs) {
      const n = r[count] ?? "";
      if (!n) return bad("This pack has more than one row. Fill in the count on each of them (0 if that batch is finished).");
      if (!/^\d{1,5}(\.0+)?$/.test(n)) return bad(`The count “${n.slice(0, 20)}” isn’t a whole number.`);
      if (!parseInt(n)) continue;
      const written = r[expiry] ?? "";
      const day = readDay(written);
      if (written && !day) return bad(`Can’t read the expiry date “${written.slice(0, 20)}”. Write it like ${EXAMPLE}.`);
      if (!day && p?.kind === "food") return bad(`Add the expiry date from the pack, like ${EXAMPLE}.`);
      if (day && day <= now) return bad(`${writeDay(day)} has passed. Count only packs you can still sell.`);
      if (day && day.getUTCFullYear() > now.getUTCFullYear() + 10) return bad(`Check the year in the expiry date ${writeDay(day)}.`);
      batches.push({ qty: parseInt(n), batchNo: (r[batchNo] ?? "").slice(0, 60) || "UNBATCHED", ...(day ? { expiryDate: day.toISOString() } : {}) });
    }
    const to = batches.reduce((a, b) => a + b.qty, 0);
    if (to < v.reserved) return bad(`${v.reserved} are held for open orders, so the count can’t be ${to}. Include the packs kept aside for those orders.`);

    const key = (bs: SheetBatch[]) => bs.map((b) => `${b.batchNo}|${b.expiryDate ?? ""}|${b.qty}`).sort().join("\n");
    const old = current.filter((b) => b.variantId.equals(v._id)).map((b) => ({ qty: b.qty, batchNo: b.batchNo, expiryDate: b.expiryDate?.toISOString() }));
    const from = v.available + v.reserved;
    return { sku: code, name, outcome: from === to && key(old) === key(batches) ? "same" : "change", variantId: v._id.toHexString(), reserved: v.reserved, from, to, batches };
  });
}

/** Applies every usable pack of the sheet together or not at all, planned afresh so orders placed since the preview count. */
export async function applyStockSheet(actor: Actor, text: string) {
  const done = await withTxn(async (s) => {
    const packs = (await planStockSheet(text, s)).filter((p) => p.outcome === "change");
    if (!packs.length) return packs;
    const now = new Date();
    const id = (p: (typeof packs)[number]) => new ObjectId(p.variantId);
    await C.variants.bulkWrite(
      packs.map((p) => ({ updateOne: { filter: { _id: id(p) }, update: { $set: { available: p.to - p.reserved, updatedAt: now } } } })),
      { session: s },
    );
    await C.batches.updateMany({ variantId: { $in: packs.map(id) }, status: "sellable", qty: { $gt: 0 } }, { $set: { qty: 0 } }, { session: s });
    const batches = packs.flatMap((p) =>
      p.batches.map((b) => ({ _id: new ObjectId(), variantId: id(p), batchNo: b.batchNo, expiryDate: b.expiryDate ? new Date(b.expiryDate) : undefined, qty: b.qty, status: "sellable" as const, receivedAt: now, note: "Stock sheet" })),
    );
    if (batches.length) await C.batches.insertMany(batches, { session: s });
    await move("adjust", packs.filter((p) => p.to !== p.from).map((p) => ({ variantId: id(p), qty: p.to - p.from })), s, { by: actor.id, reason: "Stock sheet" });
    return packs;
  });
  if (done.length) await audit(actor, "stock.sheet", "variant", undefined, `${done.length} pack(s) counted`, undefined, done.map((p) => `${p.sku}: ${p.from} → ${p.to}`));
  return done.length;
}
