import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { addressLines, type PlainOrder } from "@/components/order-bits";
import { PackLines, type PackLine } from "@/components/pack-slip";
import { PrintButton } from "@/components/print-button";
import { ButtonLink, cx, fmtDate, fmtPhone, Icon, Notice } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { day } from "@/lib/order-messages";
import { isUnconfirmedUpi, ORDER_LABEL } from "@/lib/order-rules";
import { requireAdmin } from "@/lib/session";
import type { OrderDoc } from "@/lib/types";
import { nowMs } from "@/server/core";
import { loadSettings } from "@/server/settings";

export const metadata = { title: "Packing slip" };

const DAY = 86400_000;
/** FSSAI's shelf-life rule: the packer should notice anything with fewer days left than this. */
const SHORT_DATE = 45;

/** Which batches to take: earliest expiry first and never an expired one, as takeFefo does when the stock leaves. Once it has left, only the ones that were taken. */
async function toPack(o: OrderDoc, now: number): Promise<PackLine[]> {
  const left = !["placed", "confirmed", "packing"].includes(o.status);
  return Promise.all(
    o.items.map(async (it, i) => {
      const batches =
        it.batches ??
        (left ? [] : await C.batches.find({ variantId: it.variantId, status: "sellable", qty: { $gt: 0 } }).toArray())
          .filter((b) => !b.expiryDate || b.expiryDate.getTime() > now)
          .sort((a, b) => (a.expiryDate?.getTime() ?? Infinity) - (b.expiryDate?.getTime() ?? Infinity) || a.receivedAt.getTime() - b.receivedAt.getTime());
      let missing = it.qty;
      const pick = batches.flatMap((b) => {
        const n = Math.min(missing, b.qty);
        if (!n) return [];
        missing -= n;
        const daysLeft = b.expiryDate && Math.ceil((b.expiryDate.getTime() - now) / DAY);
        return [{ n, batchNo: b.batchNo, expiry: b.expiryDate && fmtDate(b.expiryDate, false), daysLeft: daysLeft !== undefined && daysLeft < SHORT_DATE ? Math.max(0, daysLeft) : undefined }];
      });
      return { key: `${i}-${it.variantId}x${it.qty}`, name: it.name, brand: it.brand, label: it.variantLabel, image: it.image, qty: it.qty, pick, short: left ? 0 : missing };
    }),
  );
}

/** What the packer and the partner must know about the money, in one line. */
function money(o: PlainOrder) {
  if (o.status === "cancelled") return { text: "Cancelled: don’t pack or send", tone: "bg-danger-600 text-white" };
  if (isUnconfirmedUpi(o)) return { text: "Payment not confirmed yet: don’t pack", tone: "bg-danger-600 text-white" };
  if (o.paymentStatus === "cod_due") return { text: `Cash on delivery: collect ${rupees(o.pricing.totalPaise)}`, tone: "bg-saffron-100 text-ink-900" };
  return { text: "Already paid: collect nothing", tone: "bg-leaf-100 text-leaf-700" };
}

export default async function PackingSlip({ params }: PageProps<"/admin/orders/[id]/packing">) {
  await requireAdmin();
  const { id } = await params;
  const [doc, s] = await Promise.all([ObjectId.isValid(id) ? C.orders.findOne({ _id: new ObjectId(id) }) : null, loadSettings()]);
  if (!doc) notFound();
  const lines = await toPack(doc, nowMs());
  const o = plain(doc);
  const batch = doc.delivery.batchId ? await C.deliveryBatches.findOne({ _id: doc.delivery.batchId }, { projection: { code: 1, partnerName: 1 } }) : null;
  const gone = ["out_for_delivery", "delivery_failed", "delivered"].includes(o.status);
  const packed = gone || o.status === "ready_for_dispatch" || o.status === "rescheduled";
  const waiting = o.substitution?.status === "pending";
  const step = waiting ? null : o.status === "confirmed" ? "start" : o.status === "packing" ? "pack" : null;
  const order = `/admin/orders/${id}`;
  const m = money(o);
  const due = o.delivery.rescheduledFor ?? o.expectedBy;
  return (
    <div className="mx-auto max-w-2xl">
      <Link href={order} className="flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700 print:hidden">
        ← Order #{o.number}
      </Link>
      <article className="flex flex-col gap-5 rounded-3xl bg-white p-4 shadow-[var(--shadow-card)] sm:p-6 print:rounded-none print:p-0 print:shadow-none">
        <header className="space-y-3 print:order-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-500">
                <span className="hidden print:inline">{s.businessName} · </span>Packing slip
              </p>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink-900">#{o.number}</h1>
              <p className="hidden text-sm text-ink-500 sm:block print:block">Ordered {fmtDate(o.createdAt)}</p>
            </div>
            {due && !["delivered", "cancelled"].includes(o.status) && (
              <p className="shrink-0 rounded-xl border-2 border-ink-900 px-3 py-1.5 text-center text-ink-900">
                <span className="block text-xs">Deliver by</span>
                <b className="block text-lg leading-tight whitespace-nowrap">{day(due)}</b>
                {!o.delivery.rescheduledFor && <span className="block text-sm">{fmtDate(due).split(", ").at(-1)}</span>}
              </p>
            )}
          </div>
          <p className={cx("rounded-xl px-4 py-2.5 text-lg font-semibold print:border-2 print:border-black print:text-black", m.tone)}>{m.text}</p>
          {waiting && (
            <Notice tone="bad" title="Don’t pack yet">
              The customer hasn’t answered the change you suggested.
            </Notice>
          )}
          {o.status === "placed" && !isUnconfirmedUpi(o) && <Notice tone="warn">Accept the order before you pack it.</Notice>}
          {packed && !gone && (
            <div className="space-y-3 rounded-xl bg-leaf-50 p-4 print:hidden">
              <p className="flex items-center gap-2 text-lg font-semibold text-leaf-700">
                <Icon name="check" className="size-6" /> Packed and ready
              </p>
              {batch ? (
                <p className="text-ink-900">
                  Hand it to <b>{batch.partnerName}</b>, batch {batch.code}.
                </p>
              ) : (
                <ButtonLink block href="/admin/delivery">
                  Assign to a delivery batch
                </ButtonLink>
              )}
            </div>
          )}
          {gone && <Notice tone="info">{ORDER_LABEL[o.status]}. This is what was packed.</Notice>}
          {o.customerNote && (
            <p className="rounded-r-xl border-l-4 border-saffron-400 bg-saffron-50 px-4 py-2.5 break-words text-ink-900">
              <b>Customer’s note:</b> {o.customerNote}
            </p>
          )}
        </header>

        <PackLines orderId={id} step={step} title={packed ? "Items packed" : o.status === "cancelled" ? "Items" : "Items to pack"} lines={lines}>
          {["confirmed", "packing"].includes(o.status) && !waiting && (
            <Link href={`${order}#change`} className="-my-2 flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700 print:hidden">
              Item missing? Suggest a change
            </Link>
          )}
          {o.status !== "cancelled" && !gone && (
          <section aria-labelledby="pack-check" className="print:order-4">
            <h2 id="pack-check" className="text-lg font-semibold text-ink-900">
              Before you close the bag
            </h2>
            <ul className="mt-2 grid grid-cols-1 gap-2 text-ink-900 sm:grid-cols-2 print:grid-cols-2">
              {["Seal is not broken", "Label is easy to read", "Expiry date is fine", "Bill is in the bag"].map((x) => (
                <li key={x} className="flex items-center gap-2.5">
                  <Icon name="check" className="size-5 shrink-0 text-leaf-600 print:hidden" />
                  <span aria-hidden className="hidden size-4 shrink-0 rounded-sm border-2 border-black print:block" />
                  {x}
                </li>
              ))}
            </ul>
          </section>
          )}
          <section aria-labelledby="pack-to" className="rounded-2xl bg-cream-100 p-4 print:order-2 print:rounded-none print:border-y print:border-black print:px-0">
            <h2 id="pack-to" className="text-sm font-semibold text-ink-500">
              Deliver to
            </h2>
            <p className="text-lg font-semibold break-words text-ink-900">{o.address.name}</p>
            <p>
              <a href={`tel:+${o.address.phone.replace(/\D/g, "")}`} className="inline-flex min-h-11 items-center font-semibold text-burgundy-700 print:min-h-0 print:text-black">
                {fmtPhone(o.address.phone)}
              </a>
            </p>
            {addressLines(o.address)
              .slice(1)
              .map((l) => (
                <p key={l} className="break-words text-ink-900">
                  {l}
                </p>
              ))}
            {o.address.instructions && <p className="mt-2 font-semibold text-ink-900">“{o.address.instructions}”</p>}
          </section>
          <div className="grid grid-cols-2 gap-2 print:hidden">
            <PrintButton />
            <ButtonLink size="sm" variant="secondary" href={`${order}/bill`}>
              Bill
            </ButtonLink>
          </div>
        </PackLines>
      </article>
    </div>
  );
}
