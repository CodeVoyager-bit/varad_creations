import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { C, client, db } from "@/lib/db";
import { AUDIT_GROUPS, auditChanges, auditTrail, AUDIT_WORDS } from "@/server/audit-trail";
import { audit } from "@/server/core";

const priya = new ObjectId();
const order = new ObjectId();

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  await db.dropDatabase();
  await C.users.insertOne({ _id: priya, name: "Priya", email: "p@t.invalid", phoneNumber: "+919811100001", role: "admin", createdAt: new Date() });
  await db.collection("orders").insertOne({ _id: order, number: "1042", userId: "u", idempotencyKey: "k" });
  const actor = { id: priya.toHexString(), role: "admin" as const, name: "Priya" };
  await audit(actor, "order.confirm", "order", order.toHexString());
  await audit(actor, "payment.reconcile", "order", `${new ObjectId()},${order}`, "2 collection(s) settled");
  await audit(actor, "stock.receive", "variant", new ObjectId().toHexString(), "+5 batch A1");
});
afterAll(() => client.close());

it("every action the code records has words and a group", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  const used = new Set(files.flatMap((f) => [...readFileSync(path.join("src", f), "utf8").matchAll(/audit\((?:\{[^}]*\}|\w+), ([^,]*"[a-z_.]+"[^,]*),/g)].flatMap((m) => [...m[1].matchAll(/"([a-z_]+\.[a-z_.]+)"/g)].map((x) => x[1]))));
  expect(used.size).toBeGreaterThan(40);
  expect([...used].filter((a) => !AUDIT_WORDS[a])).toEqual([]);
  expect(Object.keys(AUDIT_WORDS).filter((a) => !AUDIT_GROUPS.some(([, , rx]) => rx?.test(a)))).toEqual([]);
});

it("says who and which order, and finds an order's lines, also when it was settled with others", async () => {
  const all = await auditTrail({ group: "all", q: "", limit: 2 });
  expect(all.total).toBe(3); // the real count, not the two shown
  expect(all.rows).toHaveLength(2);
  const found = await auditTrail({ group: "all", q: "#1042", limit: 50 });
  expect(found.rows.map((r) => r.what)).toEqual(["Settled delivery collections", "Accepted an order"]);
  expect(found.rows[1]).toMatchObject({ who: { name: "Priya" }, on: [{ name: "#1042", href: `/admin/orders/${order}` }] });
  expect((await auditTrail({ group: "all", q: "accepted an", limit: 50 })).total).toBe(1);
  expect((await auditTrail({ group: "stock", q: "priya", limit: 50 })).total).toBe(1);
});

it("shows only what changed, in rupees and names", () => {
  const [snacks, sweets] = [new ObjectId(), new ObjectId()];
  const names = new Map([[String(snacks), "Snacks"], [String(sweets), "Sweets"]]);
  const before = { name: "Sev", categoryId: snacks, updatedAt: new Date(1), images: ["a"], delivery: { feePaise: 3000, windowHours: 48 } };
  const after = { name: "Sev", categoryId: sweets, updatedAt: new Date(2), images: ["b"], delivery: { feePaise: 4000, windowHours: 48 } };
  expect(auditChanges(before, after, names)).toEqual([
    { label: "Category", from: "Snacks", to: "Sweets" },
    { label: "Images", from: "", to: "changed" },
    { label: "Delivery: fee", from: "₹30", to: "₹40" },
  ]);
});
