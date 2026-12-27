import Image from "next/image";
import Link from "next/link";
import { rupees } from "@/lib/money";
import { isUnconfirmedUpi, ORDER_LABEL, orderTone, PAYMENT_LABEL, paymentTone, TRACK_STEPS } from "@/lib/order-rules";
import type { Jsonify } from "@/lib/db";
import type { OrderDoc, OrderItem, OrderStatus, Pricing } from "@/lib/types";
import { PackArt } from "./product-card";
import { Badge, cx, fmtDate, fmtPhone, Icon } from "./ui";

export type PlainOrder = Jsonify<OrderDoc>;

export function StatusBadges({ o }: { o: Pick<PlainOrder, "status" | "paymentStatus"> }) {
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <Badge tone={orderTone(o.status)} className="whitespace-normal!">{isUnconfirmedUpi(o) ? "Not confirmed yet" : ORDER_LABEL[o.status]}</Badge>
      <Badge tone={paymentTone(o.paymentStatus)} className="whitespace-normal!">{PAYMENT_LABEL[o.paymentStatus]}</Badge>
    </span>
  );
}

const Pack = ({ i }: { i: Pick<OrderItem, "name" | "brand" | "image"> }) => (
  <span className="relative block size-12 shrink-0 overflow-hidden rounded-lg bg-cream-50">
    {i.image ? <Image src={i.image} alt="" fill sizes="48px" className="object-contain" /> : <PackArt name={i.name} brand={i.brand} className="size-full" />}
  </span>
);

/** What a line in a list of orders needs: not the timeline, address or payment evidence. */
export const ORDER_ROW = { number: 1, status: 1, paymentStatus: 1, createdAt: 1, "pricing.totalPaise": 1, "items.name": 1, "items.brand": 1, "items.image": 1 } as const;

export function OrderRow({ o }: { o: Pick<PlainOrder, "_id" | "number" | "status" | "paymentStatus" | "createdAt" | "pricing" | "items"> }) {
  return (
    <Link href={`/orders/${o._id}`} className="flex items-center gap-3 p-4">
      <span className="relative shrink-0">
        <Pack i={o.items[0]} />
        {o.items.length > 1 && <span className="absolute -bottom-1.5 -right-1.5 rounded-full bg-ink-900 px-1.5 text-[11px] font-bold leading-5 text-white">+{o.items.length - 1}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap justify-between gap-x-3 font-semibold">
          <span>#{o.number}</span>
          <span className="tabular-nums">{rupees(o.pricing.totalPaise)}</span>
        </span>
        <span className="block truncate text-sm text-ink-500">
          {fmtDate(o.createdAt)} · {o.items.map((i) => i.name).join(", ")}
        </span>
        <span className="mt-2 block">
          <StatusBadges o={o} />
        </span>
        {isUnconfirmedUpi(o) && o.paymentStatus === "awaiting_payment" && <span className="mt-2 block text-sm font-semibold text-burgundy-700">Tap to pay, or to tell us you’ve paid</span>}
      </span>
    </Link>
  );
}

export function ItemList({ items }: { items: Jsonify<OrderItem>[] }) {
  return (
    <ul className="divide-y divide-cream-200">
      {items.map((i, k) => (
        <li key={k} className="flex items-center gap-3 py-2.5">
          <Pack i={i} />
          <span className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-semibold">{i.name}</span>
            <span className="text-ink-500">
              {i.brand} · {i.variantLabel} · <span className="whitespace-nowrap">{i.qty} × {rupees(i.unitPricePaise)}</span>
            </span>
            {i.batches?.length ? <span className="block text-xs text-ink-500">Batch {i.batches.map((b) => `${b.batchNo} (${b.qty})`).join(", ")}</span> : null}
          </span>
          <span className="text-sm font-semibold tabular-nums">{rupees(i.lineTotalPaise)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Bill({ p }: { p: Pricing | Jsonify<Pricing> }) {
  return (
    <dl className="space-y-1 text-sm [&>div]:gap-3 [&_dt]:min-w-0">
      <div className="flex justify-between">
        <dt className="text-ink-700">Item total</dt>
        <dd className="tabular-nums">{rupees(p.subtotalPaise)}</dd>
      </div>
      {p.discountPaise > 0 && (
        <>
          <div className="flex justify-between text-leaf-700">
            <dt>Coupon {p.couponCode}</dt>
            <dd className="tabular-nums">−{rupees(p.discountPaise)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-700">Subtotal after discount</dt>
            <dd className="tabular-nums">{rupees(p.discountedSubtotalPaise)}</dd>
          </div>
        </>
      )}
      <div className="flex justify-between">
        <dt className="text-ink-700">Delivery fee</dt>
        <dd className="tabular-nums">{p.deliveryFeePaise ? rupees(p.deliveryFeePaise) : "FREE"}</dd>
      </div>
      {!!p.roundOffPaise && (
        <div className="flex justify-between">
          <dt className="text-ink-700">Round off</dt>
          <dd className="tabular-nums">−{rupees(p.roundOffPaise)}</dd>
        </div>
      )}
      <div className="flex justify-between border-t border-cream-200 pt-1.5 font-bold">
        <dt>Total</dt>
        <dd className="tabular-nums">{rupees(p.totalPaise)}</dd>
      </div>
    </dl>
  );
}

export function Tracker({ o }: { o: PlainOrder }) {
  const when = (s: OrderStatus) => {
    // a UPI order is placed from the moment its payment was seen
    const labels = s === "placed" ? ["Payment verified", "Order placed"] : [ORDER_LABEL[s]];
    return [...o.timeline].reverse().find((t) => labels.some((l) => t.event.startsWith(l)))?.at;
  };
  if (o.status === "cancelled")
    return (
      <p className="flex items-center gap-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-600">
        <Icon name="close" className="size-4 shrink-0" />
        <span className="min-w-0">Cancelled{o.cancelReason ? ` — ${o.cancelReason}` : ""}</span>
      </p>
    );
  const waiting = isUnconfirmedUpi(o);
  const reached = waiting ? -1 : TRACK_STEPS.indexOf(o.status === "delivery_failed" || o.status === "rescheduled" ? "out_for_delivery" : o.status);
  return (
    <ol className="space-y-0">
      {waiting && (
        <li className="mb-3 rounded-xl bg-saffron-50 px-3 py-2 text-sm text-saffron-700">{o.paymentStatus === "awaiting_payment" ? "Waiting for your payment. The order is placed once we have received it." : "We are checking your payment. The order is placed once we see it in our account."}</li>
      )}
      {TRACK_STEPS.map((s, i) => {
        const done = i <= reached;
        return (
          <li key={s} className="flex gap-3">
            <span className="flex flex-col items-center">
              <span className={cx("grid size-6 place-items-center rounded-full", done ? "bg-leaf-600 text-white" : "border-2 border-cream-300 bg-white")}>{done && <Icon name="check" className="size-3.5" />}</span>
              {i < TRACK_STEPS.length - 1 && <span className={cx("h-6 w-0.5", i < reached ? "bg-leaf-600" : "bg-cream-300")} />}
            </span>
            <span className="-mt-0.5 text-sm">
              <span className={cx("font-semibold", !done && "text-ink-500")}>{ORDER_LABEL[s]}</span>
              {done && when(s) && <span className="ml-2 text-xs text-ink-500">{fmtDate(when(s))}</span>}
            </span>
          </li>
        );
      })}
      {(o.status === "delivery_failed" || o.status === "rescheduled") && (
        <li className="mt-2 rounded-xl bg-saffron-50 px-3 py-2 text-sm text-saffron-700">
          {o.status === "delivery_failed" ? "We couldn't deliver on our last attempt. The shop will contact you to arrange a new time." : `Rescheduled${o.delivery.rescheduledFor ? ` for ${fmtDate(o.delivery.rescheduledFor, false)}` : ""}.`}
        </li>
      )}
    </ol>
  );
}

export const addressLines = (a: PlainOrder["address"]) => [
  `${a.name} · ${fmtPhone(a.phone)}`,
  `${a.flat}, ${a.building}`,
  `${a.street}${a.landmark ? `, near ${a.landmark}` : ""}`,
  `${a.city} ${a.pincode}`,
];
