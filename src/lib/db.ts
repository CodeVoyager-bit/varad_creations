import { MongoClient, type ClientSession, type CreateIndexesOptions, type Document } from "mongodb";
import type {
  AddressDoc,
  AuditDoc,
  BrandDoc,
  CashHandoverDoc,
  CategoryDoc,
  ContentDoc,
  CouponDoc,
  DeliveryBatchDoc,
  DeliveryInviteDoc,
  MovementDoc,
  OrderDoc,
  PaymentEventDoc,
  PriceHistoryDoc,
  ProductDoc,
  RedirectDoc,
  StockBatchDoc,
  RestockRequestDoc,
  ReviewDoc,
  SupportRequestDoc,
  VariantDoc,
} from "./types";
import type { SettingsDoc } from "./settings-defaults";
import { attachDatabasePool } from "@vercel/functions";

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI is not set. See .env.example.");

const SLOW_COMMAND_MS = 1000;

const g = globalThis as unknown as { _vcMongo?: MongoClient };
export const client = (g._vcMongo ??= (() => {
  const c = new MongoClient(uri, {
    appName: "varad-creation",
    // Atlas free/shared tiers allow 500 connections across every running copy of the app; a pool of 10
    // per copy exhausted that cap in a load test on a sister project. Transactions hold one each.
    maxPoolSize: 5,
    minPoolSize: 0,
    waitQueueTimeoutMS: 10_000,
    // ~5x less data on the wire for catalogue reads (zlib ships with the driver; Atlas supports it)
    compressors: ["zlib"],
    monitorCommands: true,
    // a connection the database or the network dropped used to leave the next click waiting with no time
    // limit: idle ones are closed, and one that hangs fails in seconds and retries on a fresh connection
    maxIdleTimeMS: 30_000,
    socketTimeoutMS: 20_000,
    connectTimeoutMS: 10_000,
    serverSelectionTimeoutMS: 10_000,
  });
  attachDatabasePool(c); // keeps the instance alive just long enough to close idle connections cleanly (no-op off Vercel)
  // slow-command log: command, collection and time only, never query values
  const inflight = new Map<number, string>();
  c.on("commandStarted", (e) => inflight.set(e.requestId, typeof e.command[e.commandName] === "string" ? e.command[e.commandName] : ""));
  c.on("commandFailed", (e) => inflight.delete(e.requestId));
  c.on("commandSucceeded", (e) => {
    const coll = inflight.get(e.requestId);
    inflight.delete(e.requestId);
    if (e.duration >= SLOW_COMMAND_MS) console.warn(`[db.slow] ${e.commandName} ${coll ?? ""} ${Math.round(e.duration)}ms`);
  });
  return c;
})());
export const db = client.db();

export interface AuthUserDoc extends Document {
  _id: import("mongodb").ObjectId;
  name: string;
  email: string;
  phoneNumber?: string | null;
  phoneNumberVerified?: boolean;
  role: "customer" | "admin" | "delivery";
  partnerType?: "permanent" | "temporary" | null;
  accessExpiresAt?: Date | null;
  activeBatchId?: string | null;
  disabled?: boolean;
  createdAt: Date;
}

export const C = {
  users: db.collection<AuthUserDoc>("user"),
  sessions: db.collection("session"),
  settings: db.collection<SettingsDoc>("settings"),
  categories: db.collection<CategoryDoc>("categories"),
  brands: db.collection<BrandDoc>("brands"),
  products: db.collection<ProductDoc>("products"),
  variants: db.collection<VariantDoc>("variants"),
  batches: db.collection<StockBatchDoc>("stock_batches"),
  movements: db.collection<MovementDoc>("inventory_movements"),
  addresses: db.collection<AddressDoc>("addresses"),
  orders: db.collection<OrderDoc>("orders"),
  paymentEvents: db.collection<PaymentEventDoc>("payment_events"),
  coupons: db.collection<CouponDoc>("coupons"),
  couponRedemptions: db.collection<{
    couponId: import("mongodb").ObjectId;
    userId: string;
    orderId: import("mongodb").ObjectId;
    status: "active" | "released";
    createdAt: Date;
  }>("coupon_redemptions"),
  deliveryBatches: db.collection<DeliveryBatchDoc>("delivery_batches"),
  invites: db.collection<DeliveryInviteDoc>("delivery_invites"),
  cashHandovers: db.collection<CashHandoverDoc>("cash_handovers"),
  support: db.collection<SupportRequestDoc>("support_requests"),
  restockRequests: db.collection<RestockRequestDoc>("restock_requests"),
  reviews: db.collection<ReviewDoc>("reviews"),
  audit: db.collection<AuditDoc>("audit_logs"),
  content: db.collection<ContentDoc<unknown>>("content"),
  redirects: db.collection<RedirectDoc>("redirects"),
  priceHistory: db.collection<PriceHistoryDoc>("price_history"),
  counters: db.collection<{ _id: string; seq: number }>("counters"),
  rateLimits: db.collection<{ _id: string; count: number; expiresAt: Date }>("rate_limits"),
  pushDevices: db.collection<{ _id?: import("mongodb").ObjectId; endpoint: string; userId: string; p256dh: string; auth: string; updatedAt: Date }>("push_devices"),
  geoCache: db.collection<{ _id: string; result: unknown; expiresAt: Date }>("geo_cache"),
  alerts: db.collection<{ _id?: import("mongodb").ObjectId; kind: string; message: string; ref?: string; resolved: boolean; at: Date }>("alerts"),
};

/** Runs fn in a multi-document transaction (needs a replica set; Atlas qualifies). */
export async function withTxn<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = client.startSession();
  try {
    let out!: T;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
}

export async function nextSeq(name: string, session?: ClientSession) {
  const r = await C.counters.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  );
  return r!.seq;
}

type IndexSpec = [collection: string, keys: Record<string, 1 | -1>, options?: CreateIndexesOptions];

/**
 * Every index the app relies on, next to the query it serves. `tests/indexes.test.ts` explains the
 * hot queries and fails on a collection scan. Equality fields first, then the sort / range field.
 */
const INDEXES: IndexSpec[] = [
  // Better Auth's MongoDB adapter creates no indexes: without these every signed-in request
  // scans the whole session collection.
  ["user", { phoneNumber: 1 }, { unique: true, sparse: true }],
  ["user", { email: 1 }],
  ["user", { role: 1, createdAt: -1 }], // admin customer / team / delivery-partner lists
  ["session", { token: 1 }, { unique: true }], // getSession, on every request
  ["session", { userId: 1 }], // endUserSessions
  ["session", { expiresAt: 1 }, { expireAfterSeconds: 0 }],
  ["account", { userId: 1 }],
  ["verification", { identifier: 1 }],
  ["verification", { expiresAt: 1 }, { expireAfterSeconds: 0 }],
  ["rateLimit", { key: 1 }], // Better Auth's own limiter, once per auth call

  ["categories", { slug: 1 }, { unique: true }],
  ["brands", { slug: 1 }, { unique: true }],
  ["products", { slug: 1 }, { unique: true }],
  ["products", { status: 1, categoryId: 1 }],
  ["products", { status: 1, brandId: 1 }],
  ["products", { updatedAt: -1 }], // admin product list, newest edit first
  ["variants", { productId: 1 }],
  ["variants", { sku: 1 }, { unique: true }],
  ["stock_batches", { variantId: 1, status: 1, expiryDate: 1 }], // FEFO picking
  ["stock_batches", { status: 1, expiryDate: 1 }], // expiry sweep, expiring-soon count
  ["stock_batches", { status: 1, receivedAt: -1 }, { partialFilterExpression: { qty: { $gt: 0 } } }], // damaged / expired / returned shelf
  ["inventory_movements", { variantId: 1, at: -1 }],
  ["inventory_movements", { at: -1 }],
  ["addresses", { userId: 1 }],

  ["orders", { userId: 1, idempotencyKey: 1 }, { unique: true }],
  ["orders", { number: 1 }, { unique: true }],
  ["orders", { userId: 1, createdAt: -1 }], // My orders, coupon first-order check
  ["orders", { status: 1, createdAt: -1 }], // admin tabs, dashboard counts
  ["orders", { createdAt: -1 }], // unfiltered list, reports, daily bars, newest orders
  ["orders", { paymentStatus: 1, createdAt: -1 }], // payments page, unpaid total
  ["orders", { stock: 1, reservationExpiresAt: 1 }], // reservation sweep, runs on every checkout
  ["orders", { "delivery.batchId": 1 }],
  // holds only orders flagged for review; queries must say `exception: { $type: "string" }` to use it
  ["orders", { status: 1, createdAt: -1 }, { name: "orders_exceptions", partialFilterExpression: { exception: { $type: "string" } } }],
  ["orders", { "cod.recordedAt": 1 }, { sparse: true }], // COD cash still to be reconciled
  ["orders", { "cod.recordedBy": 1, "cod.recordedAt": 1 }, { sparse: true }], // cash with one delivery partner
  ["orders", { "delivery.deliveredBy": 1, "delivery.deliveredAt": -1 }, { sparse: true }], // a partner's deliveries
  ["orders", { "delivery.attempts.by": 1 }, { sparse: true }], // and the ones that didn't go through
  ["orders", { "upi.reference": 1 }, { sparse: true }], // duplicate-UTR check, admin search by UTR
  ["payment_events", { orderId: 1, at: 1 }],
  ["payment_events", { at: -1 }],
  ["payment_events", { reference: 1 }, { sparse: true }], // one UTR can only pay one order
  ["coupons", { code: 1 }, { unique: true }],
  ["coupon_redemptions", { couponId: 1, userId: 1, status: 1 }],
  ["coupon_redemptions", { orderId: 1 }],
  ["delivery_batches", { partnerId: 1, status: 1 }],
  ["delivery_batches", { createdAt: -1 }],
  ["cash_handovers", { partnerId: 1, createdAt: -1 }],
  ["cash_handovers", { confirmedAt: 1, createdAt: 1 }], // waiting to be counted
  ["delivery_invites", { tokenHash: 1 }, { unique: true }],
  ["delivery_invites", { batchId: 1 }],
  ["support_requests", { status: 1, createdAt: -1 }],
  ["support_requests", { status: 1, resolvedAt: -1 }], // recently resolved
  ["support_requests", { userId: 1, createdAt: -1 }],
  ["support_requests", { ticket: 1 }, { unique: true }],
  ["restock_requests", { variantId: 1, userId: 1 }, { unique: true }],
  ["restock_requests", { notifiedAt: 1, createdAt: 1 }],
  ["reviews", { productId: 1, userId: 1 }, { unique: true }],
  ["reviews", { productId: 1, status: 1, createdAt: -1 }],
  ["reviews", { status: 1, createdAt: -1 }],
  ["audit_logs", { at: -1 }],
  ["audit_logs", { entity: 1, entityId: 1 }],
  ["redirects", { from: 1 }, { unique: true }],
  ["price_history", { variantId: 1, at: -1 }],
  ["rate_limits", { expiresAt: 1 }, { expireAfterSeconds: 0 }],
  ["push_devices", { endpoint: 1 }, { unique: true }],
  ["push_devices", { userId: 1, updatedAt: -1 }],
  ["geo_cache", { expiresAt: 1 }, { expireAfterSeconds: 0 }],
  ["alerts", { resolved: 1, at: -1 }],
];

/** Covered by a wider index above (same leading keys); dropped only after every build succeeded. */
const SUPERSEDED: [collection: string, name: string][] = [
  ["orders", "paymentStatus_1"],
  ["support_requests", "userId_1"],
];

/**
 * Idempotent; run by the seed/bootstrap scripts and the maintenance cron. One failed build (say,
 * duplicate data under a new unique index) doesn't stop the others; all failures are reported at the end.
 */
export async function ensureIndexes() {
  const results = await Promise.allSettled(
    INDEXES.map(async ([coll, keys, options]) => {
      try {
        await db.collection(coll).createIndex(keys, options);
      } catch (e) {
        // Better Auth makes some of these too, under its own names: whichever came first does the job
        const same = (await db.collection(coll).indexes()).some((i) => JSON.stringify(i.key) === JSON.stringify(keys) && !!i.unique === !!options?.unique);
        if ((e as { code?: number }).code !== 85 || !same) throw e;
      }
    }),
  );
  const failed = results.flatMap((r, i) => (r.status === "rejected" ? [`${INDEXES[i][0]} ${JSON.stringify(INDEXES[i][1])}: ${(r.reason as Error).message}`] : []));
  if (failed.length) throw new Error(`${failed.length} index build(s) failed:\n${failed.join("\n")}`);
  for (const [coll, name] of SUPERSEDED) {
    await db
      .collection(coll)
      .dropIndex(name)
      .catch((e: { code?: number }) => {
        if (e.code !== 27 && e.code !== 26) throw e; // index or collection already gone
      });
  }
}

/** Server -> client boundary: ObjectIds become hex strings, Dates become ISO strings. */
export function plain<T>(x: T): Jsonify<T> {
  return JSON.parse(JSON.stringify(x));
}

export type Jsonify<T> = T extends Date
  ? string
  : T extends import("mongodb").ObjectId
    ? string
    : T extends (infer U)[]
      ? Jsonify<U>[]
      : T extends object
        ? { [K in keyof T]: Jsonify<T[K]> }
        : T;
