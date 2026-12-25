import { ObjectId } from "mongodb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import type { OrderDoc } from "@/lib/types";
import type { Actor } from "@/server/core";
import { createBatch, markDelivered, markFailed, pickUpBatch } from "@/server/delivery";
import { confirmHandover, partnerHistory, partnerRecords, resolveDifference, startHandover } from "@/server/partner-cash";
import { reconcileCod } from "@/server/payments";
import { setTeamRole, setUserDisabled } from "@/server/team";

/** The shop's cash has a name on it from the customer's door until an admin has counted it. */
const admin: Actor = { id: new ObjectId().toHexString(), role: "admin", name: "Admin" };
let n = 0;

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  await db.dropDatabase();
  await ensureIndexes();
});
afterAll(() => client.close());

async function partner() {
  const _id = new ObjectId();
  await C.users.insertOne({ _id, name: "Ravi", email: `${_id}@t.invalid`, phoneNumber: `+9198111${String(++n).padStart(5, "0")}`, role: "delivery", partnerType: "permanent", createdAt: new Date() });
  const id = _id.toHexString();
  return { id, scope: { id, role: "delivery", partnerType: "permanent", name: "Ravi" }, actor: { id, role: "delivery", name: "Ravi" } as Actor };
}
const get = async (id: string) => (await C.orders.findOne({ _id: new ObjectId(id) }))!;
const record = async (id: string) => (await partnerRecords([id])).get(id)!;

/** COD orders packed and waiting for a partner. */
async function ready(...amounts: number[]) {
  const ids: string[] = [];
  for (const totalPaise of amounts) {
    const _id = new ObjectId();
    await C.orders.insertOne({
      _id, number: `PC${++n}`, userId: "c", idempotencyKey: `k${n}`, items: [], pricing: { totalPaise }, address: { name: "Asha", pincode: "411028" },
      paymentMethod: "cod", status: "ready_for_dispatch", paymentStatus: "cod_due", stock: "deducted", amountReceivedPaise: 0, refundedPaise: 0, refundPendingPaise: 0,
      delivery: { attempts: [] }, adminNotes: [], timeline: [], createdAt: new Date(), updatedAt: new Date(),
    } as unknown as OrderDoc);
    ids.push(_id.toHexString());
  }
  return ids;
}
async function onTheRoad(p: Awaited<ReturnType<typeof partner>>, ...amounts: number[]) {
  const ids = await ready(...amounts);
  const { batch } = await createBatch(admin, { orderIds: ids, partner: { type: "permanent", userId: p.id } });
  await pickUpBatch(p.scope, batch._id.toHexString());
  return ids;
}
const handOverParcel = async (p: Awaited<ReturnType<typeof partner>>, id: string, method: "cash" | "upi" = "cash") => {
  const o = await get(id);
  await markDelivered(p.actor, p.scope, id, { confirm: true, code: o.delivery.code, cod: { method, amountPaise: o.pricing.totalPaise } });
};

it("cash is handed over once, counted by an admin, and settles its orders", async () => {
  const p = await partner();
  const [a, b, upi] = await onTheRoad(p, 30000, 20000, 10000);
  await expect(startHandover(p.actor)).rejects.toThrow(/no cash/);
  await handOverParcel(p, a);
  await handOverParcel(p, b);
  await handOverParcel(p, upi, "upi");
  expect(await record(p.id)).toMatchObject({ cashPaise: 50000, toCountPaise: 0, upiPaise: 10000, delivered7: 3, delivered30: 3, outNow: 0 });

  const tries = await Promise.allSettled([startHandover(p.actor), startHandover(p.actor)]); // a double tap
  expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
  const [h] = (await partnerHistory(p.id)).handovers;
  expect(h).toMatchObject({ amountPaise: 50000, partnerName: "Ravi" });
  expect(await record(p.id)).toMatchObject({ cashPaise: 0, toCountPaise: 50000 });
  expect((await get(a)).paymentStatus).toBe("collection_recorded"); // saying so settles nothing
  expect(await reconcileCod(admin, [a])).toBe(0); // and it can't be settled a second way meanwhile

  const id = h._id.toHexString();
  await expect(confirmHandover({ ...admin, id: p.id }, id, 50000)).rejects.toThrow(/Someone else/);
  const counts = await Promise.allSettled([confirmHandover(admin, id, 50000), confirmHandover(admin, id, 50000)]);
  expect(counts.filter((t) => t.status === "fulfilled")).toHaveLength(1);
  for (const x of [a, b]) expect(await get(x)).toMatchObject({ paymentStatus: "paid", cod: { reconciledBy: admin.id } });
  expect(await C.paymentEvents.countDocuments({ type: "cod_reconciled", orderId: { $in: [new ObjectId(a), new ObjectId(b)] } })).toBe(2);
  expect((await get(upi)).cod!.reconciledAt).toBeUndefined(); // UPI never was in their pocket
  expect(await reconcileCod(admin, [upi])).toBe(1);
  expect(await record(p.id)).toMatchObject({ cashPaise: 0, toCountPaise: 0, upiPaise: 0, differences: 0 });
});

it("a shortage needs a note, stays on their record and blocks leaving until it is settled", async () => {
  const p = await partner();
  const [a] = await onTheRoad(p, 30000);
  await expect(setTeamRole(admin, p.id, "customer")).rejects.toThrow(/out for delivery/);
  await handOverParcel(p, a);
  await expect(setTeamRole(admin, p.id, "customer")).rejects.toThrow(/₹300 of collections/);
  const id = (await startHandover(p.actor))._id.toHexString();
  await expect(confirmHandover(admin, id, 25000)).rejects.toThrow(/₹50 less/);
  await expect(confirmHandover(admin, id, NaN)).rejects.toThrow(/amount/);
  await confirmHandover(admin, id, 25000, "Lost a ₹50 note");
  expect((await get(a)).paymentStatus).toBe("paid"); // the customer did pay in full
  expect(await record(p.id)).toMatchObject({ differences: 1, differencePaise: -5000 });
  await expect(setTeamRole(admin, p.id, "customer")).rejects.toThrow(/cash difference/);
  await expect(resolveDifference(admin, id, "ok")).rejects.toThrow(/Write how/);
  await resolveDifference(admin, id, "Paid the ₹50 next day");
  await expect(resolveDifference(admin, id, "Paid it again")).rejects.toThrow(/already settled/);
  expect(await record(p.id)).toMatchObject({ differences: 0, differencePaise: 0 });
  await setTeamRole(admin, p.id, "customer");
});

it("what the shop closes for a partner is still that partner's cash and missed delivery", async () => {
  const p = await partner();
  const [a, b] = await onTheRoad(p, 30000, 20000);
  await markDelivered(admin, "admin", a, { confirm: true, cod: { method: "cash", amountPaise: 30000 } });
  await markFailed(admin, "admin", b, "Customer not reachable");
  expect(await record(p.id)).toMatchObject({ cashPaise: 30000, delivered30: 1, missed30: 1 });
  expect((await partnerHistory(p.id)).missed[0]).toMatchObject({ reason: "Customer not reachable" });
  expect((await get(a)).timeline.at(-1)).toMatchObject({ event: "Delivered", by: "Admin" }); // who typed it is kept too
});

it("pausing a partner puts deliveries they haven't started back in the queue", async () => {
  const p = await partner();
  const [a] = await ready(10000);
  await createBatch(admin, { orderIds: [a], partner: { type: "permanent", userId: p.id } });
  await setUserDisabled(admin, p.id, true);
  expect((await get(a)).delivery).toMatchObject({ batchId: null, partnerId: null });
});
