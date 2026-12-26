import type { Metadata } from "next";
import { Suspense } from "react";
import { AddressBook } from "@/components/account-view";
import { PageLoading } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Addresses", robots: { index: false } };

export default function AddressesPage() {
  return (
    <>
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">Addresses</h1>
      <Suspense fallback={<PageLoading />}>
        <Addresses />
      </Suspense>
    </>
  );
}

async function Addresses() {
  const user = await requireUser("/account/addresses");
  const addresses = await C.addresses.find({ userId: user.id }).sort({ isDefault: -1, createdAt: -1 }).toArray();
  return <AddressBook user={{ name: user.name, phone: user.phoneNumber ?? "" }} addresses={addresses.map(({ _id, userId: _u, createdAt: _c, ...a }) => ({ ...plain(a), id: _id.toHexString() }))} />;
}
