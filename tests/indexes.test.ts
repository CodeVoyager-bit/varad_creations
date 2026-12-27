import { ObjectId, type AggregationCursor, type FindCursor } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { C, client, db, ensureIndexes } from "@/lib/db";
import { WAITING_FOR_SHOP } from "@/server/orders";

/**
 * The hot queries, as the app runs them, must be served by an index. A collection scan or an
 * in-memory SORT shows up in the query plan, so a dropped or mistyped index fails here, not in production.
 */
const id = new ObjectId();
const now = new Date();

/** The plan MongoDB chose (rejected candidates may well collection-scan or sort; they don't run). */
const winningPlan = async (q: FindCursor | AggregationCursor) => {
  const e = (await q.explain("queryPlanner")) as { queryPlanner?: { winningPlan: unknown }; stages?: { $cursor?: { queryPlanner: { winningPlan: unknown } } }[] };
  return JSON.stringify((e.queryPlanner ?? e.stages?.[0]?.$cursor?.queryPlanner)?.winningPlan);
};

// [name, query, may sort in memory]: small result sets (a handful of flagged orders) are fine to sort
const HOT: [string, () => FindCursor | AggregationCursor, boolean?][] = [
  ["session by token (every request)", () => C.sessions.find({ token: "x" })],
  ["sessions of a user", () => C.sessions.find({ userId: "x" })],
  ["account by user", () => db.collection("account").find({ userId: "x" })],
  ["Better Auth rate limit", () => db.collection("rateLimit").find({ key: "ip/sign-in" })],
  ["user by phone", () => C.users.find({ phoneNumber: "+919800000000" })],
  ["admin team", () => C.users.find({ role: "admin" }).sort({ createdAt: 1 })],
  ["customer list", () => C.users.find({ role: { $in: ["customer", "admin", "delivery"] }, partnerType: { $ne: "temporary" } }).sort({ createdAt: -1 }).limit(100)],

  ["my orders", () => C.orders.find({ userId: "u" }).sort({ createdAt: -1 }).limit(100)],
  ["all orders, newest first", () => C.orders.find({}).sort({ createdAt: -1 }).limit(200)],
  ["orders to accept", () => C.orders.find({ status: "placed", paymentStatus: { $in: ["paid", "cod_due"] } })],
  ["new-order alert, every 20 s", () => C.orders.find(WAITING_FOR_SHOP).sort({ createdAt: -1 }).limit(200)],
  ["orders by status tab", () => C.orders.find({ status: { $in: ["confirmed", "packing"] } }).sort({ createdAt: -1 })],
  ["orders in a date range", () => C.orders.find({ createdAt: { $gte: now }, status: { $ne: "cancelled" } })],
  ["UPI awaiting verification", () => C.orders.find({ paymentStatus: "verification_pending" }), true],
  ["UPI awaiting payment", () => C.orders.find({ paymentStatus: "awaiting_payment", status: { $ne: "cancelled" } }).sort({ createdAt: -1 }).limit(50)],
  ["orders with an exception", () => C.orders.find({ exception: { $type: "string" }, status: { $ne: "delivered" } })],
  ["COD cash to reconcile", () => C.orders.find({ "cod.recordedAt": { $exists: true }, "cod.reconciledAt": { $exists: false } }).sort({ "cod.recordedAt": 1 })],
  ["cash with one partner", () => C.orders.find({ "cod.recordedBy": "p", "cod.reconciledAt": { $exists: false } }).sort({ "cod.recordedAt": 1 })],
  ["a partner's deliveries", () => C.orders.find({ "delivery.deliveredBy": "p" }).sort({ "delivery.deliveredAt": -1 }).limit(30)],
  ["a partner's missed deliveries", () => C.orders.find({ "delivery.attempts.by": "p" })],
  ["a partner's handovers", () => C.cashHandovers.find({ partnerId: "p" }).sort({ createdAt: -1 }).limit(20)],
  ["handovers to count", () => C.cashHandovers.find({ confirmedAt: { $exists: false } }).sort({ createdAt: 1 })],
  ["order by UTR", () => C.orders.find({ "upi.reference": "ABC123456" })],
  ["order by the UPI amount that arrived", () => C.orders.find({ paymentMethod: "upi", "pricing.totalPaise": { $gt: 44900, $lte: 45000 }, createdAt: { $gte: now } }), true],
  ["reservation sweep", () => C.orders.find({ stock: { $in: ["reserved", "released"] }, reservationExpiresAt: { $lt: now } })],
  ["orders in a delivery batch", () => C.orders.find({ "delivery.batchId": id })],
  ["UTR already used", () => C.paymentEvents.find({ type: "upi_verified", reference: "ABC123456", orderId: { $ne: id } })],

  ["product list, newest edit", () => C.products.find({}).sort({ updatedAt: -1 }).limit(300)],
  ["damaged / expired shelf", () => C.batches.find({ status: { $in: ["damaged", "expired", "returned"] }, qty: { $gt: 0 } }).sort({ receivedAt: -1 })],
  ["expiry sweep", () => C.batches.find({ status: "sellable", qty: { $gt: 0 }, expiryDate: { $lt: now } })],
  ["FEFO picking", () => C.batches.find({ variantId: id, status: "sellable", qty: { $gt: 0 } })],
  ["delivery batches, newest", () => C.deliveryBatches.find({}).sort({ createdAt: -1 }).limit(30)],
  ["invites of a batch", () => C.invites.find({ batchId: id })],
  ["my support tickets", () => C.support.find({ userId: "u" }).sort({ createdAt: -1 })],
  ["open support tickets", () => C.support.find({ status: "open" }).sort({ createdAt: 1 })],
  ["recently resolved tickets", () => C.support.find({ status: "resolved" }).sort({ resolvedAt: -1 }).limit(20)],
  ["audit log, newest", () => C.audit.find({}).sort({ at: -1 }).limit(300)],
  ["pending reviews", () => C.reviews.find({ status: "pending" }).sort({ createdAt: 1 }).limit(100)],
];

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}: tests must run against a *_test database`);
  await db.dropDatabase();
  await ensureIndexes();
  // on empty collections every candidate plan ties; a little data makes the planner choose as it would for real
  const order = (i: number, exception?: string) => ({ number: `T${i}`, userId: `u${i % 7}`, idempotencyKey: `k${i}`, status: i % 2 ? "placed" : "delivered", createdAt: new Date(i * 1000), ...(exception ? { exception } : {}) });
  await db.collection("orders").insertMany([...Array.from({ length: 200 }, (_, i) => order(i)), order(999, "Stock is no longer available")]);
  await db.collection("stock_batches").insertMany(
    Array.from({ length: 300 }, (_, i) => ({ variantId: new ObjectId(), status: i < 3 ? "damaged" : i < 6 ? "expired" : "sellable", qty: i % 10 ? 5 : 0, receivedAt: new Date(i * 1000), expiryDate: new Date(Date.now() + i * 86400_000) })),
  );
});
afterAll(() => client.close());

describe("indexes", () => {
  it.each(HOT)("%s uses an index", async (_name, query, mayInMemorySort) => {
    const plan = await winningPlan(query());
    expect(plan).not.toContain('"stage":"COLLSCAN"');
    if (!mayInMemorySort) expect(plan).not.toContain('"stage":"SORT"');
  });

  it("the exceptions query reads the small partial index, not every order", async () => {
    const plan = await winningPlan(C.orders.find({ exception: { $type: "string" }, status: { $ne: "delivered" } }));
    expect(plan).toContain("orders_exceptions");
  });

  it("accepts the same index made first by the sign-in library, under its own name", async () => {
    await db.collection("account").dropIndex("userId_1").catch(() => {});
    await db.collection("account").createIndex({ userId: 1 }, { name: "account_userId_idx" }).catch(() => {});
    await ensureIndexes();
    expect((await db.collection("account").indexes()).filter((i) => i.key.userId)).toHaveLength(1);
  });

  it("can run again, and the superseded indexes are gone", async () => {
    await ensureIndexes();
    const names = async (c: string) => (await db.collection(c).indexes()).map((i) => i.name);
    expect(await names("orders")).not.toContain("paymentStatus_1");
    expect(await names("support_requests")).not.toContain("userId_1");
    expect(await names("orders")).toContain("paymentStatus_1_createdAt_-1");
  });
});
