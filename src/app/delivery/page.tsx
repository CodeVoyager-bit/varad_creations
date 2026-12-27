import Link from "next/link";
import { Suspense } from "react";
import { listSize, Older } from "@/components/admin-list";
import { DeliveryHome, HandOverButton } from "@/components/delivery-app";
import { differenceText, Handovers, PartnerDeliveries, PartnerStats } from "@/components/partner-record";
import { Card, cx, EmptyState, Notice, PageLoading } from "@/components/ui";
import { plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requirePartner } from "@/lib/session";
import { partnerHome, partnerView } from "@/server/delivery";
import { cashWith, partnerHistory, partnerRecords } from "@/server/partner-cash";
import type { OrderDoc } from "@/lib/types";
import { canSendCodes } from "@/server/otp";
import { loadSettings } from "@/server/settings";
import { upiLink, upiQrPng } from "@/server/upi";
import { SignOutButton } from "@/components/sign-out";

const PAGE = 20;
const TABS = [
  ["stops", "Deliveries"],
  ["cash", "Cash"],
  ["history", "History"],
] as const;

export default function DeliveryPage({ searchParams }: PageProps<"/delivery">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: Pick<PageProps<"/delivery">, "searchParams">) {
  const { user } = await requirePartner();
  const sp = await searchParams;
  const want = sp.tab;
  const size = listSize(sp, PAGE);
  const tab = TABS.find(([k]) => k === want)?.[0] ?? "stops";
  const r = (await partnerRecords([user.id])).get(user.id)!;
  return (
    <div className="space-y-4">
      <nav aria-label="Your deliveries" className="flex flex-wrap rounded-xl bg-white p-1 shadow-sm">
        {TABS.map(([k, label]) => (
          <Link key={k} href={k === "stops" ? "/delivery" : `/delivery?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={cx("flex min-h-11 flex-auto flex-wrap content-center items-center justify-center gap-x-1.5 rounded-lg px-2 text-sm font-semibold", tab === k ? "bg-ink-900 text-white" : "text-ink-700")}>
            {label}
            {k === "cash" && r.cashPaise > 0 && <span className="tabular-nums opacity-80">{rupees(r.cashPaise)}</span>}
          </Link>
        ))}
      </nav>
      {tab === "stops" && <Stops user={user} />}
      {tab === "cash" && <Cash id={user.id} size={size} differencePaise={r.differencePaise} upiPaise={r.upiPaise} />}
      {tab === "history" && (
        <>
          <PartnerStats r={r} />
          <History id={user.id} size={size} />
        </>
      )}
      <p className="flex items-center justify-between gap-3 text-xs text-ink-500">
        <span className="min-w-0">
          Signed in as {user.name} {user.partnerType === "temporary" && "(temporary access)"}
        </span>
        <SignOutButton />
      </p>
    </div>
  );
}

async function History({ id, size }: { id: string; size: number }) {
  const { delivered, missed, more } = await partnerHistory(id, size);
  return (
    <>
      <PartnerDeliveries delivered={delivered} missed={missed} />
      {more && <Older href={`?tab=history&n=${size + PAGE}`} />}
    </>
  );
}

async function Stops({ user }: { user: Awaited<ReturnType<typeof requirePartner>>["user"] }) {
  const [data, s] = await Promise.all([partnerHome(user), loadSettings()]);
  const { vpa, payeeName: payee } = s.upi;
  /** Cash on delivery, paid by UPI at the door: a QR for this order's amount and number, straight to the shop. */
  const stop = async (o: OrderDoc) => {
    const v = plain(partnerView(o));
    const upi = vpa && payee && o.status === "out_for_delivery" && v.amountToCollectPaise > 0;
    return upi ? { ...v, upi: { vpa, payee, qr: await upiQrPng(upiLink({ vpa, payee, amountPaise: v.amountToCollectPaise, orderNumber: o.number })) } } : v;
  };
  const batches = await Promise.all(
    (data?.batches ?? []).map(async (b) => ({
      id: b._id.toHexString(),
      code: b.code,
      status: b.status,
      stops: await Promise.all(data!.orders.filter((o) => o.delivery.batchId?.equals(b._id)).map(stop)),
    })),
  );
  return batches.length ? <DeliveryHome batches={batches} shopPhone={s.phone} sendsCodes={canSendCodes()} /> : (
    <>
      <h1 className="sr-only">Deliveries</h1>
      <EmptyState title="No deliveries assigned" body="When the shop assigns you a batch, it will appear here." />
    </>
  );
}

async function Cash({ id, size, differencePaise, upiPaise }: { id: string; size: number; differencePaise: number; upiPaise: number }) {
  const [held, { handovers }] = await Promise.all([cashWith(id), partnerHistory(id, size)]);
  const total = held.reduce((a, o) => a + o.cod!.collectedPaise, 0);
  return (
    <>
      {differencePaise !== 0 && <Notice tone="bad" title={`${differenceText(differencePaise)} to settle with the shop`}>The shop counted a different amount than you handed over. See the handover below.</Notice>}
      <Card className="space-y-3 p-4">
        <h1 className="text-sm font-medium text-ink-700">Cash with you</h1>
        <p className="text-3xl font-semibold tabular-nums text-ink-900">{rupees(total)}</p>
        {held.length ? (
          <>
            <ul className="divide-y divide-cream-100 text-sm">
              {held.map((o) => (
                <li key={String(o._id)} className="flex justify-between py-1.5">
                  <span>#{o.number}</span>
                  <b className="tabular-nums">{rupees(o.cod!.collectedPaise)}</b>
                </li>
              ))}
            </ul>
            <HandOverButton amount={rupees(total)} />
            <p className="text-xs text-ink-500">Tap this at the shop when you give the cash. The shop counts it and confirms.</p>
          </>
        ) : (
          <p className="text-sm text-ink-500">Nothing to hand over right now.</p>
        )}
        {upiPaise > 0 && <p className="text-sm text-ink-700">{rupees(upiPaise)} was paid by UPI. The shop checks that it arrived.</p>}
      </Card>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Your handovers</h2>
        <Handovers list={handovers} />
        {handovers.length >= size && <Older href={`?tab=cash&n=${size + PAGE}`} />}
      </Card>
    </>
  );
}
