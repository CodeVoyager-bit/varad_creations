import { client, db } from "@/lib/db";

/**
 * Read-only. Per collection: size, and how often each index has been used since the database
 * server last restarted. An index with 0 uses after a week of real traffic is only costing writes.
 * (Atlas free tiers may refuse $collStats / $indexStats; the line then says so.)
 */
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(0)} KB`);

async function main() {
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
  for (const name of names) {
    const c = db.collection(name);
    const stats = await c
      .aggregate<{ storageStats: { count: number; size: number; avgObjSize: number } }>([{ $collStats: { storageStats: {} } }])
      .next()
      .catch(() => null);
    const s = stats?.storageStats;
    console.log(`\n${name}  ${s ? `${s.count} docs, ${kb(s.size)}, avg ${Math.round(s.avgObjSize)} B` : `${await c.estimatedDocumentCount()} docs`}`);
    const idx = await c.aggregate<{ name: string; accesses: { ops: number; since: Date } }>([{ $indexStats: {} }]).toArray().catch(() => null);
    if (!idx) console.log("  (index usage not available on this tier)");
    for (const i of idx ?? []) console.log(`  ${i.accesses.ops === 0 && i.name !== "_id_" ? "UNUSED" : "      "} ${i.name}  ${i.accesses.ops} uses since ${i.accesses.since.toISOString().slice(0, 10)}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.close());
