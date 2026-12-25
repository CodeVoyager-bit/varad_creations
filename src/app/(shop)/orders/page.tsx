import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listSize, More } from "@/components/admin-list";
import { StatusBadges } from "@/components/order-bits";
import { ReorderButton } from "@/components/shopper-extras";
import { ButtonLink, EmptyState, fmtDate, Icon, PageLoading } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };

const PAGE = 20;

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-4">
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">My orders</h1>
      <Suspense fallback={<PageLoading />}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: Pick<PageProps<"/orders">, "searchParams">) {
  const sp = await searchParams;
  const user = await requireUser("/orders");
  // the list shows a summary line per order, not the timeline, address or payment evidence
  const [found, total] = await Promise.all([
    C.orders
      .find({ userId: user.id }, { projection: { number: 1, status: 1, paymentStatus: 1, createdAt: 1, "pricing.totalPaise": 1, "items.name": 1 } })
      .sort({ createdAt: -1 })
      .limit(listSize(sp, PAGE))
      .toArray(),
    C.orders.countDocuments({ userId: user.id }),
  ]);
  const orders = plain(found);
  if (!orders.length) return <EmptyState title="No orders yet" body="Your orders will appear here." action={<ButtonLink href="/products">Start shopping</ButtonLink>} />;
  return (
    <>
    <ul className="space-y-3">
      {orders.map((o) => (
        <li key={o._id} className="rounded-2xl bg-white shadow-[var(--shadow-card)]">
          <Link href={`/orders/${o._id}`} className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                #{o.number} · {rupees(o.pricing.totalPaise)}
              </p>
              <p className="truncate text-sm text-ink-500">
                {fmtDate(o.createdAt)} · {o.items.map((i) => i.name).join(", ")}
              </p>
              <div className="mt-2">
                <StatusBadges o={o} />
              </div>
            </div>
            <Icon name="chevron" className="size-5 text-ink-300" />
          </Link>
          {["delivered", "cancelled"].includes(o.status) && <ReorderButton orderId={o._id} className="-mt-1 px-4 pb-4" />}
        </li>
      ))}
    </ul>
    <More shown={orders.length} total={total} query={sp} page={PAGE} />
    </>
  );
}
