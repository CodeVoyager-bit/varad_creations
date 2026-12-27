import Link from "next/link";
import { ObjectId } from "mongodb";
import { reconcile } from "@/app/actions/admin";
import { ActionForm, SelectAll } from "@/components/admin-ui";
import { CountHandover } from "@/components/partner-record";
import { LiveSearch } from "@/components/live-search";
import { UpiRow } from "@/components/upi-check";
import { Button, Card, EmptyState, fmtDate, Notice } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees, toPaise } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { nowMs } from "@/server/core";

export const metadata = { title: "Payments" };

const FIND_DAYS = 30;
/** UPI orders an amount in the account could be for: exactly that amount, or (typed by hand) rounded up by some paise. */
async function ordersForAmount(q: string) {
  let paise: number;
  try {
    paise = toPaise(q.replace(/[₹,\s]/g, ""));
  } catch {
    return null;
  }
  const since = new Date(nowMs() - FIND_DAYS * 86400_000);
  const found = plain(await C.orders.find({ paymentMethod: "upi", "pricing.totalPaise": { $gt: paise - 100, $lte: paise }, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(50).toArray());
  const exact = found.filter((o) => o.pricing.totalPaise === paise);
  return { paise, exact: exact.length > 0, orders: exact.length ? exact : found.filter((o) => o.pricing.totalPaise + (o.pricing.roundOffPaise ?? 0) >= paise) };
}

export default async function Payments({ searchParams }: PageProps<"/admin/payments">) {
  await requireAdmin();
  const q = String((await searchParams).q ?? "").trim().slice(0, 20);
  const match = q ? await ordersForAmount(q) : null;
  const [verify, awaiting, exceptions, cod, refunds, handovers] = await Promise.all([
    C.orders.find({ paymentStatus: "verification_pending" }).sort({ "upi.submittedAt": 1 }).toArray(),
    C.orders.find({ paymentStatus: "awaiting_payment", status: { $ne: "cancelled" } }).sort({ createdAt: -1 }).toArray(),
    // payments still being checked are in the first list already
    C.orders.find({ exception: { $type: "string" }, status: { $ne: "delivered" }, paymentStatus: { $ne: "verification_pending" } }).toArray(),
    C.orders.find({ "cod.recordedAt": { $exists: true }, "cod.reconciledAt": { $exists: false }, "cod.handoverId": { $exists: false } }).sort({ "cod.recordedAt": 1 }).toArray(),
    C.orders.find({ paymentStatus: "refund_pending" }).toArray(),
    C.cashHandovers.find({ confirmedAt: { $exists: false } }).sort({ createdAt: 1 }).toArray(),
  ]);
  const partners = await C.users.find({ _id: { $in: [...new Set(cod.map((o) => o.cod!.recordedBy))].filter(ObjectId.isValid).map((x) => new ObjectId(x)) } }, { projection: { name: 1 } }).toArray();
  const partnerName = (id: string) => partners.find((p) => p._id.toHexString() === id)?.name ?? "partner";
  const open = [...verify, ...awaiting];
  const sameAmount = (o: { pricing: { totalPaise: number } }) => open.filter((x) => x.pricing.totalPaise === o.pricing.totalPaise).length > 1;
  const row = (o: (typeof verify)[number], extra: React.ReactNode) => (
    <li key={String(o._id)} className="flex items-center gap-3 border-b border-cream-100 py-2.5 last:border-0">
      <span className="min-w-0 flex-1 text-sm">
        <Link href={`/admin/orders/${o._id}`} className="font-semibold text-burgundy-700 hover:underline">
          #{o.number}
        </Link>{" "}
        · <b className="tabular-nums">{rupees(o.pricing.totalPaise)}</b>
        <span className="block break-words">{o.address.name}</span>
        <span className="block break-words text-xs text-ink-500">{extra}</span>
      </span>
      <Link href={`/admin/orders/${o._id}`} className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-burgundy-600 px-4 text-sm font-semibold text-white md:min-h-9">
        Open
      </Link>
    </li>
  );
  const codByPartner = Object.entries(
    cod.reduce<Record<string, typeof cod>>((m, o) => ((m[o.cod!.recordedBy] ??= []).push(o), m), {}),
  );
  return (
    <div className="space-y-4">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Payments</h1>
      <p className="text-sm text-ink-500">Every UPI order asks for its own amount, a few paise under the total, so an amount in your account belongs to one order. “I’ve paid” and screenshots are never proof: confirm only what you see in the bank or UPI app.</p>
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Money arrived? Find its order</h2>
        <LiveSearch placeholder="Exact amount, e.g. 449.99" label="Amount received" />
        {q && !match && <Notice tone="warn">Type the amount as your bank shows it, like 449.99.</Notice>}
        {match && !match.orders.length && <Notice tone="warn">No UPI order in the last {FIND_DAYS} days asked for {rupees(match.paise)}. It may be a cash-on-delivery order paid at the door, or not a shop payment.</Notice>}
        {match && match.orders.length > 0 && (
          <>
            {!match.exact && <Notice tone="warn">No order asked for exactly {rupees(match.paise)}. The customer may have rounded one of these, so match the name, time or UTR first. Use “Different amount or UTR” to record it.</Notice>}
            <ul>
              {match.orders.map((o) => (
                <UpiRow key={o._id} o={o} sameAmount={sameAmount(o)} />
              ))}
            </ul>
          </>
        )}
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">UPI payments to check ({verify.length})</h2>
        {verify.length ? (
          <ul>
            {plain(verify).map((o) => (
              <UpiRow key={o._id} o={o} sameAmount={sameAmount(o)} />
            ))}
          </ul>
        ) : (
          <EmptyState title="Nothing to check" />
        )}
      </Card>
      {exceptions.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold text-danger-600">Payment & stock exceptions ({exceptions.length})</h2>
          <ul>{exceptions.map((o) => row(o, o.exception))}</ul>
        </Card>
      )}
      {handovers.length > 0 && (
        <Card className="space-y-3 p-4" id="handovers">
          <h2 className="font-semibold">Cash handed over, to count ({handovers.length})</h2>
          {handovers.map((h) => (
            <CountHandover key={String(h._id)} h={h} />
          ))}
        </Card>
      )}
      <Card className="p-4" id="cod">
        <h2 className="mb-1 font-semibold">COD collections to settle ({cod.length})</h2>
        <p className="mb-2 text-xs text-ink-500">Cash still with delivery partners, and UPI they took at the door. Partners hand cash over from their app; settle here only what you already have, and UPI once you see it in the account.</p>
        {codByPartner.length ? (
          codByPartner.map(([pid, list]) => (
            <ActionForm key={pid} draft={`settle-cod:${pid}`} action={reconcile} resetOnSuccess confirm={{ title: "Have you received this money?", body: "The orders you ticked will be marked as settled.", yes: "Yes, received" }} className="mb-3 rounded-xl border border-cream-200 p-3">
              <div id={`cod-${pid}`}>
                <p className="mb-1 flex items-center gap-2 font-semibold">
                  <SelectAll name="ids" formId={`cod-${pid}`} />
                  <span className="min-w-0">
                    {partnerName(pid)} · {rupees(list.reduce((a, o) => a + o.cod!.collectedPaise, 0))}
                  </span>
                </p>
                {list.map((o) => (
                  <label key={String(o._id)} className="flex min-h-11 items-center gap-3 py-1 text-sm md:min-h-8">
                    <input type="checkbox" name="ids" value={String(o._id)} className="size-4 shrink-0 accent-burgundy-600" />#{o.number} · {rupees(o.cod!.collectedPaise)} {o.cod!.method}
                    {o.cod!.reference ? ` (${o.cod!.reference})` : ""} · {fmtDate(o.cod!.recordedAt)}
                  </label>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <input name="note" aria-label="Note about this cash" placeholder="Note (e.g. cash counted)" className="h-11 min-w-0 flex-1 basis-48 rounded-lg border border-cream-300 px-2 text-base md:h-9 md:text-sm" />
                <Button size="sm" variant="success">
                  Mark selected settled
                </Button>
              </div>
            </ActionForm>
          ))
        ) : (
          <EmptyState title="All collections settled" />
        )}
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">Refunds to complete ({refunds.length})</h2>
        {refunds.length ? <ul>{refunds.map((o) => row(o, `${rupees(o.refundPendingPaise)} pending`))}</ul> : <EmptyState title="No pending refunds" />}
      </Card>
      <Card className="p-4">
        <h2 className="font-semibold">Waiting for the customer to pay ({awaiting.length})</h2>
        <p className="mb-2 text-xs text-ink-500">Cancelled by themselves when the time to pay ends. If the money is already here, confirm it.</p>
        {awaiting.length ? (
          <ul>
            {plain(awaiting).map((o) => (
              <UpiRow key={o._id} o={o} sameAmount={sameAmount(o)} />
            ))}
          </ul>
        ) : (
          <EmptyState title="None" />
        )}
      </Card>
    </div>
  );
}
