import { ObjectId } from "mongodb";
import { C, withTxn } from "@/lib/db";
import { rupees } from "@/lib/money";
import type { CashHandoverDoc } from "@/lib/types";
import { AppError, audit, type Actor } from "./core";
import { settleCod } from "./payments";

/**
 * What each delivery partner answers for: the shop's cash and the parcels. Cash collected at the door
 * stays "with" the partner until they hand it over and an admin has counted it. A difference is kept
 * against that handover, open, until an admin writes how it was settled.
 */
const unsettled = { "cod.reconciledAt": { $exists: false } };
const inPocket = { ...unsettled, "cod.method": "cash" as const, "cod.handoverId": { $exists: false } };
const OPEN_DIFFERENCE = { differencePaise: { $exists: true, $ne: 0 }, resolvedAt: { $exists: false } };

export const cashWith = (partnerId: string) => C.orders.find({ "cod.recordedBy": partnerId, ...inPocket }).sort({ "cod.recordedAt": 1 }).toArray();

/** "I'm handing over ₹X": everything in their pocket goes into one handover, which waits to be counted. */
export async function startHandover(partner: Actor) {
  const h = await withTxn(async (s) => {
    const held = await C.orders.find({ "cod.recordedBy": partner.id, ...inPocket }, { session: s }).toArray();
    if (!held.length) throw new AppError("There is no cash with you to hand over.");
    const doc: CashHandoverDoc = {
      _id: new ObjectId(),
      partnerId: partner.id,
      partnerName: partner.name ?? "Delivery partner",
      orderIds: held.map((o) => o._id),
      amountPaise: held.reduce((a, o) => a + o.cod!.collectedPaise, 0),
      createdAt: new Date(),
    };
    const r = await C.orders.updateMany({ _id: { $in: doc.orderIds }, ...inPocket }, { $set: { "cod.handoverId": doc._id } }, { session: s });
    if (r.modifiedCount !== held.length) throw new AppError("This cash has just changed. Refresh and try again.", "conflict");
    await C.cashHandovers.insertOne(doc, { session: s });
    return doc;
  });
  await audit(partner, "payment.handover", "handover", h._id.toHexString(), `${h.partnerName} handed over ${rupees(h.amountPaise)}, ${h.orderIds.length} order(s)`);
  return h;
}

/** The shop counted it: the orders are settled, since the customers paid; a difference stays with the partner. */
export async function confirmHandover(actor: Actor, id: string, receivedPaise: number, note = "") {
  if (!Number.isInteger(receivedPaise) || receivedPaise < 0) throw new AppError("Enter the amount you counted.");
  const text = note.trim().slice(0, 300);
  const h = await withTxn(async (s) => {
    const doc = ObjectId.isValid(id) ? await C.cashHandovers.findOne({ _id: new ObjectId(id), confirmedAt: { $exists: false } }, { session: s }) : null;
    if (!doc) throw new AppError("This handover was already counted.", "conflict");
    if (doc.partnerId === actor.id) throw new AppError("Someone else has to count the cash you handed over.");
    const differencePaise = receivedPaise - doc.amountPaise;
    if (differencePaise && text.length < 5) throw new AppError(`That is ${rupees(Math.abs(differencePaise))} ${differencePaise < 0 ? "less" : "more"} than ${doc.partnerName} handed over. Write what happened in the note.`);
    const set = { confirmedAt: new Date(), confirmedBy: actor.id, confirmedByName: actor.name, receivedPaise, differencePaise, ...(text ? { note: text } : {}) };
    await C.cashHandovers.updateOne({ _id: doc._id }, { $set: set }, { session: s });
    const orders = await C.orders.find({ _id: { $in: doc.orderIds }, "cod.handoverId": doc._id, ...unsettled }, { session: s }).toArray();
    for (const o of orders) await settleCod(actor, o, `Handed over by ${doc.partnerName}`, s);
    return { ...doc, ...set };
  });
  await audit(actor, "payment.handover.count", "handover", id, `${h.partnerName}: said ${rupees(h.amountPaise)}, counted ${rupees(receivedPaise)}${text ? ` (${text})` : ""}`);
  return h;
}

export async function resolveDifference(actor: Actor, id: string, resolution: string) {
  const text = resolution.trim().slice(0, 300);
  if (text.length < 5) throw new AppError("Write how it was settled.");
  const h = ObjectId.isValid(id)
    ? await C.cashHandovers.findOneAndUpdate({ _id: new ObjectId(id), partnerId: { $ne: actor.id }, ...OPEN_DIFFERENCE }, { $set: { resolvedAt: new Date(), resolvedBy: actor.id, resolution: text } })
    : null;
  if (!h) throw new AppError("This difference is already settled.");
  await audit(actor, "payment.handover.resolve", "handover", id, `${h.partnerName}, ${rupees(Math.abs(h.differencePaise!))}: ${text}`);
}

export interface PartnerRecord {
  /** cash in their pocket, cash they say they handed over, and UPI taken at the door that nobody checked yet */
  cashPaise: number;
  toCountPaise: number;
  upiPaise: number;
  /** open differences: how many, and their sum (negative = short) */
  differences: number;
  differencePaise: number;
  outNow: number;
  delivered7: number;
  delivered30: number;
  withoutCode30: number;
  missed30: number;
}

/** The numbers behind each partner's name, for the shop and for the partner themself. */
export async function partnerRecords(ids: string[], now = new Date()) {
  const since = (days: number) => new Date(now.getTime() - days * 86400_000);
  const count = (cond: unknown) => ({ $sum: { $cond: [cond, 1, 0] } });
  const [money, out, delivered, missed, diffs] = await Promise.all([
    C.orders
      .aggregate<{ _id: { by: string; method: "cash" | "upi"; handed: boolean }; sum: number }>([
        { $match: { "cod.recordedBy": { $in: ids }, ...unsettled } },
        { $group: { _id: { by: "$cod.recordedBy", method: "$cod.method", handed: { $gt: ["$cod.handoverId", null] } }, sum: { $sum: "$cod.collectedPaise" } } },
      ])
      .toArray(),
    C.orders.aggregate<{ _id: string; n: number }>([{ $match: { status: "out_for_delivery", "delivery.partnerId": { $in: ids } } }, { $group: { _id: "$delivery.partnerId", n: { $sum: 1 } } }]).toArray(),
    C.orders
      .aggregate<{ _id: string; week: number; month: number; withoutCode: number }>([
        { $match: { "delivery.deliveredBy": { $in: ids }, "delivery.deliveredAt": { $gte: since(30) } } },
        { $group: { _id: "$delivery.deliveredBy", week: count({ $gte: ["$delivery.deliveredAt", since(7)] }), month: { $sum: 1 }, withoutCode: count({ $eq: ["$delivery.withoutCode", true] }) } },
      ])
      .toArray(),
    C.orders
      .aggregate<{ _id: string; n: number }>([
        { $match: { "delivery.attempts.by": { $in: ids } } },
        { $unwind: "$delivery.attempts" },
        { $match: { "delivery.attempts.by": { $in: ids }, "delivery.attempts.at": { $gte: since(30) } } },
        { $group: { _id: "$delivery.attempts.by", n: { $sum: 1 } } },
      ])
      .toArray(),
    C.cashHandovers.aggregate<{ _id: string; n: number; sum: number }>([{ $match: { partnerId: { $in: ids }, ...OPEN_DIFFERENCE } }, { $group: { _id: "$partnerId", n: { $sum: 1 }, sum: { $sum: "$differencePaise" } } }]).toArray(),
  ]);
  return new Map<string, PartnerRecord>(
    ids.map((id) => {
      const mine = money.filter((m) => m._id.by === id);
      const sum = (f: (m: (typeof money)[number]["_id"]) => boolean) => mine.filter((m) => f(m._id)).reduce((a, m) => a + m.sum, 0);
      const d = delivered.find((x) => x._id === id);
      const diff = diffs.find((x) => x._id === id);
      return [
        id,
        {
          cashPaise: sum((m) => m.method === "cash" && !m.handed),
          toCountPaise: sum((m) => m.method === "cash" && m.handed),
          upiPaise: sum((m) => m.method === "upi"),
          differences: diff?.n ?? 0,
          differencePaise: diff?.sum ?? 0,
          outNow: out.find((x) => x._id === id)?.n ?? 0,
          delivered7: d?.week ?? 0,
          delivered30: d?.month ?? 0,
          withoutCode30: d?.withoutCode ?? 0,
          missed30: missed.find((x) => x._id === id)?.n ?? 0,
        },
      ];
    }),
  );
}

/** Latest first: what they delivered, what they couldn't, and every handover. */
export async function partnerHistory(partnerId: string, limit = 20) {
  const [delivered, missed, handovers] = await Promise.all([
    C.orders.find({ "delivery.deliveredBy": partnerId }).sort({ "delivery.deliveredAt": -1 }).limit(limit).toArray(),
    C.orders
      .aggregate<{ _id: ObjectId; number: string; at: Date; reason: string; note?: string }>([
        { $match: { "delivery.attempts.by": partnerId } },
        { $unwind: "$delivery.attempts" },
        { $match: { "delivery.attempts.by": partnerId } },
        { $sort: { "delivery.attempts.at": -1 } },
        { $limit: limit },
        { $project: { number: 1, at: "$delivery.attempts.at", reason: "$delivery.attempts.reason", note: "$delivery.attempts.note" } },
      ])
      .toArray(),
    C.cashHandovers.find({ partnerId }).sort({ createdAt: -1 }).limit(limit).toArray(),
  ]);
  return { delivered, missed, handovers, more: [delivered, missed, handovers].some((l) => l.length >= limit) };
}
