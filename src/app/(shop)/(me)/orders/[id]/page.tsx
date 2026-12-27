import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ObjectId } from "mongodb";
import { addressLines, Bill, ItemList, StatusBadges, Tracker } from "@/components/order-bits";
import { CancelOrder, Countdown, PaymentForm, SubstitutionDecision, SupportForm } from "@/components/order-customer";
import { UpiPay } from "@/components/upi-pay";
import { Badge, ButtonLink, Card, fmtDate, Icon, Notice, PageLoading } from "@/components/ui";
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
import { deliveryPhoto } from "@/server/storage";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

export default function OrderPage(props: PageProps<"/orders/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <OrderDetail {...props} />
    </Suspense>
  );
}

async function OrderDetail({ params, searchParams }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  const { placed: justPlaced } = await searchParams;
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
  // paid too late, or so they say: the order is cancelled, but the money may still have come
  const checkingLate = isLapsedUpi(o) && o.paymentStatus === "verification_pending";
  const clarified = needsPayment ? o.upi?.clarification : undefined;
  // what approving the shop's suggestion would give back
  const back = o.amountReceivedPaise - o.refundedPaise - o.refundPendingPaise - (o.substitution?.pricing.totalPaise ?? 0);
  const gone = o.items.filter((i) => !o.substitution?.items.some((x) => x.variantId === i.variantId));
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
        checkTime={s.upi.checkTime}
        payOnly={checking || !!clarified}
      />
    );
  }

  const photo = o.status === "delivered" ? deliveryPhoto(o.delivery.photoFileId, o.delivery.deliveredAt) : null;
  const push = pushKey && !["delivered", "cancelled"].includes(o.status) && <PushSwitch quiet pushKey={pushKey} />;
  const noUpi = (
    <Notice tone="bad" title="UPI payment isn't available right now">
      Please call {s.phone} — the shop will help you complete this order.
    </Notice>
  );

  return (
    <div className="space-y-4">
      <Link href="/orders" className="mb-0 flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700">
        ← All orders
      </Link>
      {/* only while still true: not after confirming or cancelling */}
      {placed && o.status === "placed" && o.paymentMethod === "cod" && (
        <Notice tone="good" title="Order placed">
          The shop will confirm your order shortly. Pay on delivery.
        </Notice>
      )}

      {needsPayment && (
        <Card className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 id="pay-status" tabIndex={-1} className="font-display text-2xl font-semibold outline-none">
              {clarified ? "We couldn’t find your payment" : "Pay to place your order"}
            </h2>
            {o.paymentDeadline && <Countdown until={o.paymentDeadline} />}
          </div>
          {clarified && (
            <>
              <Notice tone="warn" title="Message from the shop">
                {clarified}
              </Notice>
              <PaymentForm orderId={o._id} label={`I’ve paid ${rupees(o.pricing.totalPaise)}`} proof="optional" existingRef={o.upi?.reference} />
            </>
          )}
          {!pay ? noUpi : clarified ? <PayLater label="Not paid yet? Pay now">{pay}</PayLater> : pay}
        </Card>
      )}

      {(checking || checkingLate) && (
        <Card className="overflow-hidden">
          <div className="space-y-2 bg-saffron-100 px-4 py-6 text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-saffron-400 text-ink-900">
              <Icon name="clock" className="size-8" />
            </span>
            <h2 id="pay-status" tabIndex={-1} className="font-display text-[1.75rem] font-bold leading-tight text-balance text-ink-900 outline-none">
              We’re checking your payment
            </h2>
            <p className="text-ink-900">
              Thank you for telling us you paid <b className="whitespace-nowrap">{rupees(o.pricing.totalPaise)}</b>.<br />
              <b>{checking ? "Your order isn’t confirmed yet." : "The time to pay had run out, so this order is cancelled for now."}</b>
            </p>
          </div>
          <div className="space-y-4 p-4">
            <div className="rounded-xl border-2 border-saffron-400 px-4 py-3">
              <p className="text-sm font-semibold text-ink-700">How long does it take?</p>
              <p className="text-xl font-semibold text-balance text-ink-900">Usually {s.upi.checkTime}</p>
              <p className="mt-1 text-sm text-ink-700">It isn’t instant: a person at the shop looks for your payment in our account{s.openingHours ? ` during shop hours (${s.openingHours})` : ""}.</p>
            </div>
            <ul className="space-y-2">
              {[
                "You don’t need to pay again.",
                checking ? "This page will say “Confirmed” once we have found your payment. You’ll always find it under Orders." : "If the money reached us, we’ll bring your order back, or refund you if the items are gone.",
                ...(checking ? [`We deliver within ${s.delivery.windowHours} hours after that.`] : []),
              ].map((line) => (
                <li key={line} className="flex gap-2">
                  <Icon name="check" className="mt-0.5 size-5 shrink-0 text-leaf-600" /> {line}
                </li>
              ))}
            </ul>
            {o.upi?.proofFileId || o.upi?.reference ? (
              <p className="rounded-xl bg-leaf-50 px-4 py-3 font-semibold break-words text-leaf-700">{o.upi.reference ? `We have your transaction ID: ${o.upi.reference}` : "We have your screenshot."}</p>
            ) : (
              <div className="border-t border-cream-200 pt-4">
                <PaymentForm orderId={o._id} label="Send to the shop" proof="only" variant="secondary" />
              </div>
            )}
            <p className="text-sm text-ink-700">
              Taking longer? Call{" "}
              <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center font-semibold whitespace-nowrap text-burgundy-700">
                {s.phone}
              </a>
            </p>
            {checking && (pay ? <PayLater label="Didn’t finish paying? Pay now">{pay}</PayLater> : noUpi)}
          </div>
        </Card>
      )}
      {checking && push}

      {isLapsedUpi(o) && !checkingLate && (
        <Card className="space-y-3 p-4">
          <h2 className="font-display text-2xl font-semibold">Did you already pay?</h2>
          <p className="text-ink-700">The time to pay ran out, so this order was cancelled. If you had paid {rupees(o.pricing.totalPaise)}, tell us. We’ll check, then bring your order back or refund you. Please don’t pay now.</p>
          <PaymentForm orderId={o._id} label={`Yes, I paid ${rupees(o.pricing.totalPaise)}`} proof="optional" />
        </Card>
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
            <p className="text-sm text-ink-500">Give it to our delivery partner once you have your parcel.{o.delivery.codeSentAt && ` We also sent it to the phone ending ${o.address.phone.slice(-4)}, by WhatsApp or SMS from MiniMoth.`}</p>
          </div>
          <b className="font-mono text-2xl tracking-[0.1em] text-leaf-700">{o.delivery.code}</b>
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
      {o.substitution?.status === "pending" && (
        <Card className="space-y-3 border-2 border-saffron-400 p-4">
          <h2 className="font-semibold">The shop suggests a change to your order</h2>
          {o.substitution.note && <p className="text-sm text-ink-700">{o.substitution.note}</p>}
          {gone.length > 0 && <p className="text-sm">Not available: {gone.map((i) => `${i.name} (${i.variantLabel})`).join(", ")}. Your order would be:</p>}
          <ItemList items={o.substitution.items} />
          <Bill p={o.substitution.pricing} />
          {o.paymentMethod === "upi" && back > 0 && <p className="text-sm text-leaf-700">If you approve, {rupees(back)} will be refunded to you.</p>}
          <SubstitutionDecision orderId={o._id} />
        </Card>
      )}

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Order status</h2>
        <Tracker o={o} />
        {!["delivered", "cancelled"].includes(o.status) && <AutoRefresh />}
      </Card>
      {!checking && push}

      {photo && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Photo of your delivery</h2>
          <a href={photo} target="_blank" rel="noopener" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a short-lived link: the image optimiser can't fetch it */}
            <img src={photo} alt="Your parcel as our delivery partner handed it over" className="max-h-96 rounded-xl" />
          </a>
        </Card>
      )}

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

function PayLater({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="border-t border-cream-200 pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-burgundy-700">{label}</summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}
