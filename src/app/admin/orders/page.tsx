import Link from "next/link";
import type { Filter } from "mongodb";
import { listSize, More } from "@/components/admin-list";
import { LiveSearch } from "@/components/live-search";
import { StatusBadges } from "@/components/order-bits";
import { cx, EmptyState, fmtDate, fmtPhone } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import type { OrderDoc } from "@/lib/types";
import { escapeRegex } from "@/server/core";

export const metadata = { title: "Orders" };

const PAGE = 50;
const TABS: [string, string, (now: Date) => Filter<OrderDoc>][] = [
  ["all", "All", () => ({})],
  ["new", "New", () => ({ status: "placed" })],
  ["accept", "To accept", () => ({ status: "placed", paymentStatus: { $in: ["paid", "cod_due"] } })],
  ["packing", "Packing", () => ({ status: { $in: ["confirmed", "packing"] } })],
  ["ready", "Ready for dispatch", () => ({ status: { $in: ["ready_for_dispatch", "rescheduled"] } })],
  ["out", "Out for delivery", () => ({ status: "out_for_delivery" })],
  ["failed", "Failed attempts", () => ({ status: "delivery_failed" })],
  ["delayed", "Delayed", (now) => ({ status: { $nin: ["delivered", "cancelled"] }, expectedBy: { $lt: now } })],
  ["exceptions", "Exceptions", () => ({ exception: { $type: "string" }, status: { $ne: "delivered" } })],
  ["done", "Delivered", () => ({ status: "delivered" })],
  ["cancelled", "Cancelled", () => ({ status: "cancelled" })],
];

/** Nothing is due once an order is finished, or before it is confirmed; phones then leave the line out. */
function DueBy({ o }: { o: { status: string; expectedBy?: string } }) {
  const due = o.expectedBy && !["delivered", "cancelled"].includes(o.status) ? o.expectedBy : null;
  const late = !!due && new Date(due) < new Date();
  return (
    <td className={cx("p-3 text-xs", late ? "font-semibold text-danger-600" : "text-ink-500", !due && "max-md:hidden")}>
      <span className="md:hidden">{late ? "Was due by" : "Deliver by"} </span>
      {due ? fmtDate(due) : "—"}
    </td>
  );
}

export default async function AdminOrders({ searchParams }: PageProps<"/admin/orders">) {
  await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.find((t) => t[0] === sp.tab) ?? TABS[0];
  const q = String(sp.q ?? "").trim().slice(0, 40);
  const filter: Filter<OrderDoc> = { ...tab[2](new Date()) };
  if (q) {
    // a phone number is stored without the spaces and leading 0 people type or paste
    const plainQ = /^[+\d\s-]+$/.test(q) ? q.replace(/[\s-]/g, "").replace(/^0/, "") : q.replace(/^#/, "");
    const rx = new RegExp(escapeRegex(plainQ), "i");
    filter.$or = [{ number: rx }, { "address.phone": rx }, { "address.name": rx }, { "upi.reference": rx }];
  }
  // the table needs one summary row per order, not timelines, notes or payment evidence
  const [found, total] = await Promise.all([
    C.orders
      .find(filter, { projection: { number: 1, createdAt: 1, exception: 1, status: 1, paymentStatus: 1, paymentMethod: 1, expectedBy: 1, "pricing.totalPaise": 1, "address.name": 1, "address.phone": 1, "address.pincode": 1, "items.qty": 1 } })
      .sort({ createdAt: -1 })
      .limit(listSize(sp, PAGE))
      .toArray(),
    C.orders.countDocuments(filter),
  ]);
  const orders = plain(found);
  return (
    <div className="space-y-4">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">
        Orders <span className="text-base font-normal text-ink-500">{total.toLocaleString("en-IN")}</span>
      </h1>
      <LiveSearch placeholder="Number, phone, name or UTR" label="Search orders" keep={{ tab: tab[0] }} />
      <nav className="scrollbar-none flex gap-1 overflow-x-auto" aria-label="Order filters">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/admin/orders?tab=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={k === tab[0] ? "page" : undefined} className={cx("shrink-0 rounded-full px-3.5 py-2.5 text-sm font-semibold md:py-1.5", k === tab[0] ? "bg-burgundy-600 text-white" : "bg-white text-ink-700")}>
            {l}
          </Link>
        ))}
      </nav>
      {orders.length ? (
        <div className="overflow-x-auto rounded-2xl bg-white shadow-[var(--shadow-card)]">
          <table className="stack orders w-full min-w-[720px] text-sm">
            <thead className="border-b border-cream-200 text-left text-xs uppercase text-ink-500">
              <tr>
                <th className="p-3">Order</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Items</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Due by</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o._id} className="border-b border-cream-100 last:border-0 hover:bg-cream-50">
                  <td className="p-3">
                    <Link href={`/admin/orders/${o._id}`} className="text-base font-semibold text-burgundy-700 hover:underline md:text-sm">
                      #{o.number}
                    </Link>
                    <span className="block text-xs text-ink-500">{fmtDate(o.createdAt)}</span>
                    {o.exception && <span className="block text-xs font-semibold text-danger-600">⚠ Needs attention</span>}
                  </td>
                  <td className="p-3">
                    <span className="break-words">{o.address.name}</span>
                    <span className="block text-xs text-ink-500">
                      {fmtPhone(o.address.phone)} · {o.address.pincode}
                    </span>
                  </td>
                  <td className="p-3 text-ink-700">{o.items.reduce((a, i) => a + i.qty, 0)} pcs</td>
                  <td className="p-3">
                    <StatusBadges o={o} />
                  </td>
                  <td className="p-3 text-right">
                    <span className="text-base font-semibold tabular-nums md:text-sm">{rupees(o.pricing.totalPaise)}</span>
                    <span className="block text-xs uppercase text-ink-500">{o.paymentMethod}</span>
                  </td>
                  <DueBy o={o} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No orders here" body={q ? "Try another tab, or fewer letters or digits." : undefined} />
      )}
      <More shown={orders.length} total={total} query={sp} page={PAGE} />
    </div>
  );
}
