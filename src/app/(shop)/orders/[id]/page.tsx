import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ObjectId } from "mongodb";
import { addressLines, Bill, ItemList, StatusBadges, Tracker } from "@/components/order-bits";
import { CancelOrder, Countdown, PaymentForm, SubstitutionDecision, SupportForm } from "@/components/order-customer";
import { UpiPay } from "@/components/upi-pay";
import { Badge, ButtonLink, Card, fmtDate, Notice, PageLoading } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { CUSTOMER_CANCELLABLE, isLapsedUpi, isUnconfirmedUpi } from "@/lib/order-rules";
import { requireUser } from "@/lib/session";
import { lapseIfDue } from "@/server/orders";
import { loadSettings } from "@/server/settings";
import { upiLink, upiQrPng } from "@/server/upi";
import { RateItems } from "@/components/reviews";
import { AutoRefresh, ReorderButton } from "@/components/shopper-extras";
import { PushSwitch } from "@/components/push-switch";
import { pushPublicKey } from "@/server/push";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

export default function OrderPage(props: PageProps<"/orders/[id]">) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-4">
      <Suspense fallback={<PageLoading />}>
        <OrderDetail {...props} />
      </Suspense>
    </div>
  );
}

async function OrderDetail({ params, searchParams }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  const { placed: justPlaced, noapp } = await searchParams;
  const placed = justPlaced === "1";
  const user = await requireUser(`/orders/${id}`);
  if (!ObjectId.isValid(id)) notFound();
  await lapseIfDue(id); // request-time expiry check, independent of the cron
  const doc = await C.orders.findOne({ _id: new ObjectId(id), userId: user.id });
  if (!doc) notFound();
  const o = plain(doc);
  const s = await loadSettings();
  const pushKey = pushPublicKey();
  const tickets = await C.support.find({ userId: user.id, orderId: doc._id }).sort({ createdAt: -1 }).toArray();
  // one entry per product; earlier ratings by this customer pre-fill the stars
  const rateable = o.status === "delivered" ? [...new Map(doc.items.map((i) => [i.productId.toHexString(), { productId: i.productId.toHexString(), name: i.name, brand: i.brand, image: i.image }])).values()] : [];
  const mine = rateable.length
    ? Object.fromEntries(
        (await C.reviews.find({ userId: user.id, productId: { $in: doc.items.map((i) => i.productId) } }).toArray()).map((r) => [r.productId.toHexString(), { rating: r.rating, text: r.text, status: r.status }]),
      )
    : {};

  // the badges say the same: placed only once the money has been seen
  const needsPayment = isUnconfirmedUpi(o) && o.paymentStatus === "awaiting_payment";
  const checking = isUnconfirmedUpi(o) && !needsPayment;
  let pay: React.ReactNode = null;
  if ((needsPayment || checking) && s.upi.vpa && s.upi.payeeName) {
    const link = upiLink({ vpa: s.upi.vpa, payee: s.upi.payeeName, amountPaise: o.pricing.totalPaise, orderNumber: o.number });
    pay = (
      <UpiPay
        orderId={o._id}
        amountPaise={o.pricing.totalPaise}
        payee={s.upi.payeeName}
        vpa={s.upi.vpa}
        note={`Order ${o.number}`}
        link={link}
        qr={await upiQrPng(link)}
        missingApp={typeof noapp === "string" ? noapp : undefined}
        claimed={checking}
        clarified={!!o.upi?.clarification}
        existingRef={o.upi?.reference}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Link href="/orders" className="text-sm font-semibold text-burgundy-700">
        ← All orders
      </Link>
      {/* only while still true: not after paying, confirming or cancelling */}
      {placed && o.status === "placed" && (o.paymentMethod === "cod" || o.paymentStatus === "awaiting_payment") && (
        <Notice tone={o.paymentMethod === "upi" ? "warn" : "good"} title={o.paymentMethod === "upi" ? "One step left: pay for your order" : "Order placed"}>
          {o.paymentMethod === "upi"
            ? "We’ve kept your items aside. Pay below, then tap “I’ve paid”. We check the payment and confirm your order."
            : "The shop will confirm your order shortly. Pay on delivery."}
        </Notice>
      )}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-semibold">Order #{o.number}</h1>
            <p className="text-sm text-ink-500">{isUnconfirmedUpi(o) ? "Ordered" : "Placed"} {fmtDate(o.createdAt)}</p>
          </div>
          <StatusBadges o={o} />
        </div>
        {["delivered", "cancelled"].includes(o.status) && <ReorderButton orderId={String(o._id)} className="mt-3" />}
        <p className="mt-3 rounded-xl bg-cream-100 px-3 py-2 text-sm">
          {o.expectedBy && !["delivered", "cancelled"].includes(o.status) ? (
            <>
              Expected by <b>{fmtDate(o.expectedBy)}</b> — within {s.delivery.windowHours} hours of confirmation ({fmtDate(o.confirmedAt)}).
            </>
          ) : o.status === "delivered" ? (
            <>Delivered {fmtDate(o.delivery.deliveredAt)}.</>
          ) : o.status === "cancelled" ? (
            <>This order was cancelled.</>
          ) : (
            <>Delivery within {s.delivery.windowHours} hours of confirmation. The window starts when the shop confirms your order{o.paymentMethod === "upi" ? " after verifying payment" : ""}.</>
          )}
        </p>
        {o.exception && o.status !== "cancelled" && <Notice tone="warn" className="mt-3">The shop is reviewing something on this order and will contact you shortly.</Notice>}
      </Card>

      {o.status === "out_for_delivery" && o.delivery.code && (
        <Card className="flex items-center justify-between gap-4 border-2 border-leaf-600/40 p-4">
          <div>
            <h2 className="font-semibold">Your delivery code</h2>
            <p className="text-sm text-ink-500">Give it to our delivery partner once you have your parcel.</p>
          </div>
          <b className="font-mono text-3xl tracking-[0.15em] text-leaf-700">{o.delivery.code}</b>
        </Card>
      )}

      {(needsPayment || checking) && (
        <Card className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{checking ? "We’re checking your payment" : "Pay by UPI"}</h2>
            {needsPayment && o.paymentDeadline && <Countdown until={o.paymentDeadline} />}
          </div>
          {o.upi?.clarification && <Notice tone="warn" title="Message from the shop">{o.upi.clarification}</Notice>}
          {checking && (
            <>
              <p className="text-sm text-ink-700">
                Your order isn’t confirmed yet. We look for {rupees(o.pricing.totalPaise)} in our account ourselves and confirm the order as soon as we see it{s.openingHours ? `, during shop hours (${s.openingHours})` : ""}. You don’t need to pay again.
              </p>
              {o.upi?.proofFileId && <p className="text-sm text-leaf-700">We have your screenshot.</p>}
              {o.upi?.reference ? (
                <p className="text-sm">
                  Your transaction ID: <b className="break-all">{o.upi.reference}</b>
                </p>
              ) : (
                <PaymentForm orderId={o._id} label="Send to the shop" quiet addOnly />
              )}
            </>
          )}
          {!pay ? (
            <Notice tone="bad" title="UPI payment isn't available right now">
              Please call {s.phone} — the shop will help you complete this order.
            </Notice>
          ) : checking ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-burgundy-700">Didn’t finish paying? Pay now</summary>
              <div className="pt-2">{pay}</div>
            </details>
          ) : (
            pay
          )}
        </Card>
      )}
      {o.paymentMethod === "cod" && o.paymentStatus === "cod_due" && o.status !== "cancelled" && (
        <Notice tone="info">Pay {rupees(o.pricing.totalPaise)} on delivery, in cash or by UPI to our delivery partner.</Notice>
      )}
      {(o.refundPendingPaise > 0 || o.refundedPaise > 0) && (
        <Notice tone="info" title="Refund">
          {o.refundPendingPaise > 0 && <>A refund of {rupees(o.refundPendingPaise)} is being processed{s.policy.refundProcessingDays ? ` (usually within ${s.policy.refundProcessingDays} days)` : ""}. </>}
          {o.refundedPaise > 0 && <>{rupees(o.refundedPaise)} has been refunded.</>}
        </Notice>
      )}
      {isLapsedUpi(o) &&
        (o.paymentStatus === "verification_pending" ? (
          <Notice tone="info" title="We’re checking your payment">
            If {rupees(o.pricing.totalPaise)} reached us, we’ll bring your order back, or refund you if the items are gone.
          </Notice>
        ) : (
          <Card className="space-y-3 p-4">
            <h2 className="font-semibold">Did you already pay?</h2>
            <p className="text-sm text-ink-700">The time to pay ran out, so this order was cancelled. If you had paid {rupees(o.pricing.totalPaise)}, tell us. We’ll check, then bring your order back or refund you. Please don’t pay now.</p>
            <PaymentForm orderId={o._id} label={`Yes, I paid ${rupees(o.pricing.totalPaise)}`} quiet />
          </Card>
        ))}

      {o.substitution?.status === "pending" && (
        <Card className="space-y-3 border-2 border-saffron-400 p-4">
          <h2 className="font-semibold">The shop suggests a change to your order</h2>
          {o.substitution.note && <p className="text-sm text-ink-700">{o.substitution.note}</p>}
          <ItemList items={o.substitution.items} />
          <Bill p={o.substitution.pricing} />
          {o.paymentMethod === "upi" && o.amountReceivedPaise > o.substitution.pricing.totalPaise && (
            <p className="text-sm text-leaf-700">If you approve, {rupees(o.amountReceivedPaise - o.refundedPaise - o.refundPendingPaise - o.substitution.pricing.totalPaise)} will be refunded to you.</p>
          )}
          <SubstitutionDecision orderId={o._id} />
        </Card>
      )}

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Order status</h2>
        <Tracker o={o} />
        {!["delivered", "cancelled"].includes(o.status) && <AutoRefresh />}
      </Card>
      {pushKey && !["delivered", "cancelled"].includes(o.status) && <PushSwitch quiet pushKey={pushKey} />}

      {rateable.length > 0 && (
        <Card className="p-4">
          <h2 className="font-semibold">Rate your items</h2>
          <p className="text-sm text-ink-500">Your stars help other shoppers. The shop checks each review before it appears, with your first name and initial.</p>
          <RateItems orderId={o._id} items={rateable} mine={mine} />
        </Card>
      )}

      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Items</h2>
        <ItemList items={o.items} />
        <div className="mt-2 border-t border-cream-200 pt-3">
          <Bill p={o.pricing} />
          <p className="mt-1 text-xs text-ink-500">Payment: {o.paymentMethod === "upi" ? "UPI" : "Cash on delivery"}</p>
        </div>
      </Card>

      <Card className="p-4 text-sm">
        <h2 className="mb-1 font-semibold">Delivery address</h2>
        {addressLines(o.address).map((l) => (
          <p key={l} className="text-ink-700">
            {l}
          </p>
        ))}
        {o.address.instructions && <p className="mt-1 text-ink-500">Note: {o.address.instructions}</p>}
      </Card>

      <div className="flex flex-wrap gap-2">
        {CUSTOMER_CANCELLABLE.includes(o.status) && <CancelOrder orderId={o._id} />}
        {o.status !== "placed" && o.status !== "cancelled" && (
          <ButtonLink variant="secondary" href={`/orders/${o._id}/bill`}>
            View bill
          </ButtonLink>
        )}
      </div>

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Need help with this order?</h2>
        {tickets.map((t) => (
          <div key={t.ticket} className="rounded-xl bg-cream-100 px-3 py-2 text-sm">
            <p className="flex justify-between">
              <b>{t.ticket}</b>
              <Badge tone={t.status === "open" ? "warn" : "good"}>{t.status === "open" ? "Open" : "Resolved"}</Badge>
            </p>
            <p className="text-ink-700">{t.message}</p>
            {t.resolution && <p className="mt-1 text-leaf-700">Shop: {t.resolution}</p>}
          </div>
        ))}
        <SupportForm orderId={o._id} />
        <p className="text-xs text-ink-500">
          Or call / WhatsApp {s.phone}. {!CUSTOMER_CANCELLABLE.includes(o.status) && o.status !== "cancelled" && o.status !== "delivered" && "Packing has started, so cancellations go through a support request."}
        </p>
      </Card>
    </div>
  );
}
