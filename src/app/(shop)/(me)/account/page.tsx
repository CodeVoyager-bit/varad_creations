import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountNav } from "@/components/account-nav";
import { ORDER_ROW, OrderRow } from "@/components/order-bits";
import { Avatar, ButtonLink, fmtPhone, Icon, PageLoading } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My account", robots: { index: false } };

export default function AccountPage() {
  return (
    <>
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">My account</h1>
      <Suspense fallback={<PageLoading />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const user = await requireUser("/account");
  const [found, address] = await Promise.all([
    C.orders.find({ userId: user.id }, { projection: ORDER_ROW }).sort({ createdAt: -1 }).limit(3).toArray(),
    C.addresses.findOne({ userId: user.id }, { sort: { isDefault: -1, createdAt: -1 } }),
  ]);
  const orders = plain(found);
  return (
    <div className="space-y-4">
      <section aria-label="My details" className="flex gap-4 rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
        <Avatar name={user.name} className="size-16 text-3xl" />
        <div className="min-w-0 flex-1">
          <p className="break-words font-display text-xl font-extrabold leading-tight tracking-[-0.01em]">{user.name}</p>
          <p className="mt-0.5 text-[15px] text-ink-500">{fmtPhone(user.phoneNumber)}</p>
          <Link href="/account/settings" className="-mb-2.5 inline-flex min-h-11 items-center gap-1.5 pr-3 text-sm font-semibold text-burgundy-700 hover:underline">
            <Icon name="edit" className="size-4" /> Edit details
          </Link>
        </div>
      </section>

      {user.role !== "customer" && (
        <Link href={user.role === "admin" ? "/admin" : "/delivery"} className="flex min-h-14 items-center gap-3 rounded-2xl bg-ink-900 px-4 font-semibold text-white">
          <Icon name={user.role === "admin" ? "store" : "truck"} />
          <span className="flex-1">Open the {user.role === "admin" ? "admin portal" : "delivery app"}</span>
          <Icon name="chevron" />
        </Link>
      )}

      <section aria-labelledby="recent" className="rounded-2xl bg-white shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between px-4 pt-2">
          <h2 id="recent" className="py-2 font-semibold">
            Recent orders
          </h2>
          {orders.length > 0 && (
            <Link href="/orders" className="inline-flex min-h-11 items-center text-sm font-semibold text-burgundy-700 hover:underline">
              View all
            </Link>
          )}
        </div>
        {orders.length ? (
          <ul>
            {orders.map((o, i) => (
              <li key={o._id} className={i ? "hidden border-t border-cream-200 md:block" : undefined}>
                <OrderRow o={o} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex items-center justify-between gap-3 px-4 pb-4">
            <p className="text-sm text-ink-500">Nothing ordered yet.</p>
            <ButtonLink href="/products" size="sm">
              Start shopping
            </ButtonLink>
          </div>
        )}
      </section>

      <div className="md:hidden">
        <AccountNav hub={{ address: address && `${address.label}: ${address.flat}, ${address.building}` }} />
      </div>
    </div>
  );
}
