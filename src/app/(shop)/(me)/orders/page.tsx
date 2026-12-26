import type { Metadata } from "next";
import { Suspense } from "react";
import { listSize, More } from "@/components/admin-list";
import { ORDER_ROW, OrderRow } from "@/components/order-bits";
import { ReorderButton } from "@/components/shopper-extras";
import { ButtonLink, EmptyState, PageLoading } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };

const PAGE = 20;

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <>
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">My orders</h1>
      <Suspense fallback={<PageLoading />}>
        <List searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function List({ searchParams }: Pick<PageProps<"/orders">, "searchParams">) {
  const sp = await searchParams;
  const user = await requireUser("/orders");
  const [found, total] = await Promise.all([
    C.orders
      .find({ userId: user.id }, { projection: ORDER_ROW })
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
          <OrderRow o={o} />
          {["delivered", "cancelled"].includes(o.status) && <ReorderButton orderId={o._id} className="-mt-1 px-4 pb-4" />}
        </li>
      ))}
    </ul>
    <More shown={orders.length} total={total} query={sp} page={PAGE} />
    </>
  );
}
