import Link from "next/link";
import { createBatchA } from "@/app/actions/admin";
import { listSize, More } from "@/components/admin-list";
import { BatchCreator } from "@/components/admin-delivery";
import { differenceText } from "@/components/partner-record";
import { Badge, Card, fmtDate } from "@/components/ui";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { partnerRecords } from "@/server/partner-cash";

export const metadata = { title: "Delivery" };

const PAGE = 20;

export default async function Delivery({ searchParams }: PageProps<"/admin/delivery">) {
  await requireAdmin();
  const sp = await searchParams;
  const [ready, batches, partners, failed, batchCount] = await Promise.all([
    C.orders.find({ status: { $in: ["ready_for_dispatch", "rescheduled"] }, "delivery.batchId": null }).sort({ "address.pincode": 1 }).toArray(),
    C.deliveryBatches.find({}).sort({ createdAt: -1 }).limit(listSize(sp, PAGE)).toArray(),
    C.users.find({ role: "delivery" }).sort({ name: 1 }).toArray(),
    C.orders.find({ status: "delivery_failed" }).toArray(),
    C.deliveryBatches.estimatedDocumentCount(),
  ]);
  const counts = await C.orders
    .aggregate<{ _id: string; total: number; done: number }>([
      { $match: { "delivery.batchId": { $in: batches.map((b) => b._id) } } },
      { $group: { _id: { $toString: "$delivery.batchId" }, total: { $sum: 1 }, done: { $sum: { $cond: [{ $in: ["$status", ["delivered", "delivery_failed"]] }, 1, 0] } } } },
    ])
    .toArray();
  const records = await partnerRecords(partners.map((p) => String(p._id)));
  // one-day partners stay listed only while something is still open with them
  const answering = partners.map((p) => ({ p, r: records.get(String(p._id))! })).filter(({ p, r }) => p.partnerType !== "temporary" || r.outNow || r.cashPaise || r.toCountPaise || r.upiPaise || r.differences);
  return (
    <div className="space-y-4">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Delivery</h1>
      {failed.length > 0 && (
        <Card className="border-2 border-danger-600/30 p-4">
          <h2 className="mb-1 font-semibold text-danger-600">Unsuccessful deliveries to resolve ({failed.length})</h2>
          {failed.map((o) => (
            <Link key={String(o._id)} href={`/admin/orders/${o._id}`} className="block py-2 text-sm text-burgundy-700 underline">
              {[`#${o.number}`, o.address.name, o.delivery.attempts.at(-1)?.reason].filter(Boolean).join(" · ")}
            </Link>
          ))}
        </Card>
      )}
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">New delivery batch</h2>
        <BatchCreator
          action={createBatchA}
          orders={ready.map((o) => ({ id: String(o._id), label: `#${o.number} · ${o.address.pincode} ${o.address.street} · ${o.paymentMethod === "cod" && o.paymentStatus === "cod_due" ? `COD ${rupees(o.pricing.totalPaise)}` : "Prepaid"}${o.status === "rescheduled" ? " · rescheduled" : ""}` }))}
          partners={partners.filter((p) => !p.disabled && p.partnerType === "permanent").map((p) => ({ id: String(p._id), name: p.name }))}
        />
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">Batches</h2>
        <ul className="divide-y divide-cream-100">
          {batches.map((b) => {
            const c = counts.find((x) => x._id === String(b._id));
            return (
              <li key={String(b._id)} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/admin/delivery/${b._id}`} className="font-semibold text-burgundy-700 hover:underline">
                    {b.code}
                  </Link>{" "}
                  · {b.partnerName} {b.partnerType === "temporary" && <Badge tone="warn">temporary</Badge>}
                  <span className="block text-xs text-ink-500">
                    {fmtDate(b.createdAt)} · {c?.done ?? 0}/{c?.total ?? b.orderIds.length} resolved
                  </span>
                </span>
                <Badge tone={b.status === "completed" ? "good" : b.status === "revoked" ? "bad" : "info"}>{b.status.replace("_", " ")}</Badge>
              </li>
            );
          })}
        </ul>
        <More shown={batches.length} total={batchCount} query={sp} page={PAGE} />
      </Card>
      <Card className="p-4" id="partners">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Delivery partners: cash and deliveries</h2>
          <Link href="/admin/team#add" className="inline-flex min-h-11 items-center text-sm font-semibold text-burgundy-700 underline md:min-h-0">
            Add a partner
          </Link>
        </div>
        <p className="mb-2 text-xs text-ink-500">Cash stays on a partner’s name until they hand it over and you have counted it.</p>
        {answering.length ? (
          <ul className="divide-y divide-cream-100">
            {answering.map(({ p, r }) => (
              <li key={String(p._id)}>
                <Link href={`/admin/delivery/partners/${p._id}`} className="flex items-center justify-between gap-3 py-3 text-sm hover:bg-cream-50">
                  <span className="min-w-0">
                    <b>{p.name}</b> {p.partnerType === "temporary" && <Badge tone="warn">temporary</Badge>} {p.disabled && <Badge tone="bad">paused</Badge>}
                    <span className="block text-xs text-ink-500">
                      {r.outNow} out now · last 30 days: {r.delivered30} delivered, {r.missed30} couldn’t deliver, {r.withoutCode30} without the code
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <b className="tabular-nums">{rupees(r.cashPaise)}</b>
                    {r.toCountPaise > 0 && <Badge tone="warn">{rupees(r.toCountPaise)} to count</Badge>}
                    {r.differences > 0 && <Badge tone="bad">{r.differencePaise ? differenceText(r.differencePaise) : "Difference to settle"}</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">No delivery partners yet.</p>
        )}
      </Card>
    </div>
  );
}
