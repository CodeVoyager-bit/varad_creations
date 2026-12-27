import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { listSize, Older } from "@/components/admin-list";
import { CountHandover, Handovers, PartnerDeliveries, PartnerStats } from "@/components/partner-record";
import { Badge, Card, fmtDate, fmtPhone } from "@/components/ui";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { cashWith, partnerHistory, partnerRecords } from "@/server/partner-cash";

export const metadata = { title: "Delivery partner" };

const PAGE = 20;

export default async function Partner({ params, searchParams }: PageProps<"/admin/delivery/partners/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const size = listSize(await searchParams, PAGE);
  const u = ObjectId.isValid(id) ? await C.users.findOne({ _id: new ObjectId(id) }) : null;
  if (!u) notFound();
  const [records, held, history] = await Promise.all([partnerRecords([id]), cashWith(id), partnerHistory(id, size)]);
  const r = records.get(id)!;
  const waiting = history.handovers.filter((h) => !h.confirmedAt);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/admin/delivery" className="text-sm font-semibold text-burgundy-700">
        ← Delivery
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">
            {u.name} {u.partnerType === "temporary" && <Badge tone="warn">temporary</Badge>} {u.disabled && <Badge tone="bad">paused</Badge>}
          </h1>
          <p className="text-sm text-ink-500">
            {fmtPhone(u.phoneNumber)} · {r.outNow} out for delivery now
          </p>
        </div>
        <a href={`tel:${u.phoneNumber}`} className="inline-flex h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-black/10">
          Call
        </a>
      </div>
      <PartnerStats r={r} />
      <Card className="space-y-3 p-4">
        <h2 className="flex justify-between gap-2 font-semibold">
          <span className="min-w-0">Cash with {u.name}</span> <span className="tabular-nums">{rupees(r.cashPaise)}</span>
        </h2>
        {held.length > 0 && (
          <>
            <ul className="divide-y divide-cream-100 text-sm">
              {held.map((o) => (
                <li key={String(o._id)} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2 py-1.5">
                  <Link href={`/admin/orders/${o._id}`} className="font-semibold text-burgundy-700 hover:underline">
                    #{o.number}
                  </Link>
                  <span className="text-ink-500">{fmtDate(o.cod!.recordedAt)}</span>
                  <b className="tabular-nums">{rupees(o.cod!.collectedPaise)}</b>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-500">
              They hand it over from the Cash tab of their delivery app. If they can’t open it,{" "}
              <Link href="/admin/payments#cod" className="font-semibold text-burgundy-700 underline">
                settle it order by order
              </Link>
              .
            </p>
          </>
        )}
        {waiting.map((h) => (
          <CountHandover key={String(h._id)} h={h} />
        ))}
        {r.upiPaise > 0 && (
          <p className="text-sm text-ink-700">
            <b className="tabular-nums">{rupees(r.upiPaise)}</b> taken by UPI at the door is not checked yet.{" "}
            <Link href="/admin/payments#cod" className="font-semibold text-burgundy-700 underline">
              Check it in Payments
            </Link>
          </p>
        )}
      </Card>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Cash handovers</h2>
        <Handovers list={history.handovers} admin />
      </Card>
      <PartnerDeliveries delivered={history.delivered} missed={history.missed} admin />
      {history.more && <Older href={`?n=${size + PAGE}`} />}
    </div>
  );
}
