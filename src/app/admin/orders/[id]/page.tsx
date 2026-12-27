import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import {
  acceptOrder,
  adminCancel,
  adminDelivered,
  adminFailed,
  beginPacking,
  orderNote,
  orderReady,
  proposeSub,
  refundDone,
  refundStart,
  reschedule,
  withdrawSub,
} from "@/app/actions/admin";
import { ActionButton, ActionForm, Disclosure, QuickPick } from "@/components/admin-ui";
import { addressLines, Bill, ItemList, type PlainOrder } from "@/components/order-bits";
import { UpiDecision } from "@/components/upi-check";
import { Badge, Button, ButtonLink, Card, Field, fmtDate, fmtPhone, Icon, Input, Notice, Select, Choice, cx } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { orderUpdateMessages } from "@/lib/order-messages";
import { canMoveOrder, isLapsedUpi, isUnconfirmedUpi, ORDER_LABEL, PAYMENT_LABEL, paymentTone, type Tone } from "@/lib/order-rules";
import { requireAdmin } from "@/lib/session";
import { siteUrl } from "@/lib/site";
import { FAILURE_REASONS } from "@/server/delivery";
import { lapseIfDue } from "@/server/orders";
import { loadSettings } from "@/server/settings";
import { deliveryPhoto, signFileUrl } from "@/server/storage";
import { toIstInput } from "@/lib/ist";
import { nowMs } from "@/server/core";

export const metadata = { title: "Order" };

const contact = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 font-semibold";

/** Where the order stands: how far the packing, the delivery and the money are, each on its own. */
function standing(o: PlainOrder, partner: boolean): { label: string; value: string; tone: Tone }[] {
  const left = !["placed", "confirmed", "packing"].includes(o.status);
  const order = {
    label: "Order",
    ...(o.status === "cancelled"
      ? { value: "Cancelled", tone: "bad" as const }
      : isUnconfirmedUpi(o)
        ? { value: "Not confirmed yet", tone: "warn" as const }
        : o.status === "placed"
          ? { value: "New, not accepted", tone: "warn" as const }
          : { value: o.status === "delivered" ? "Completed" : "Accepted", tone: "good" as const }),
  };
  const payment = { label: "Payment", value: PAYMENT_LABEL[o.paymentStatus], tone: paymentTone(o.paymentStatus) };
  if (o.status === "cancelled") return [order, payment];
  return [
    order,
    { label: "Packing", ...(left ? { value: "Packed", tone: "good" } : o.status === "packing" ? { value: "Packing now", tone: "warn" } : { value: "Not started", tone: "neutral" }) },
    {
      label: "Delivery",
      ...(o.status === "delivered"
        ? { value: "Delivered", tone: "good" }
        : o.status === "delivery_failed"
          ? { value: "Couldn’t deliver", tone: "bad" }
          : o.status === "out_for_delivery"
            ? { value: "On the way", tone: "info" }
            : partner
              ? { value: "Partner chosen", tone: "info" }
              : { value: "No partner yet", tone: left ? "warn" : "neutral" }),
    },
    payment,
  ];
}

/** The one thing to do now, and why. Nothing for an order that is finished. */
function nextStep(o: PlainOrder, partner?: string): { title: string; why: string } | null {
  if (o.substitution?.status === "pending") return { title: "Wait for the customer’s answer", why: "You suggested a change to this order. Don’t pack it until they accept. No answer? Send “Change to approve” on WhatsApp, or take it back to pack the order as it was." };
  if (isUnconfirmedUpi(o)) return { title: "Check the payment", why: `Look for exactly ${rupees(o.pricing.totalPaise)} in your bank or UPI app.` };
  if (o.status === "placed") return { title: "Accept the order", why: "The customer is waiting to hear back. Accept it once you know you have the items." };
  if (o.status === "confirmed") return { title: "Pack the order", why: "This opens the packing slip, where you tick each item as it goes in the bag." };
  if (o.status === "packing") return { title: "Finish packing", why: "Mark it ready once every item is in the bag." };
  if (o.status === "delivery_failed") return { title: "Agree a new day", why: `The last attempt didn’t work${o.delivery.attempts.at(-1) ? `: ${o.delivery.attempts.at(-1)!.reason}` : ""}. Call the customer, then set the day.` };
  if (o.status === "out_for_delivery") return { title: `${partner ?? "The delivery partner"} is on the way`, why: "The partner marks it delivered at the door. Do it here only if they can’t." };
  if (o.status === "ready_for_dispatch" || o.status === "rescheduled")
    return partner
      ? { title: `Hand it to ${partner}`, why: "It is packed and on their list. It moves to “On the way” when they start the delivery." }
      : { title: "Choose who delivers it", why: `It is packed and waiting${o.delivery.rescheduledFor ? `, to go out again on ${fmtDate(o.delivery.rescheduledFor, false)}` : ""}.` };
  if (o.paymentStatus === "refund_pending") return { title: `Send ${rupees(o.refundPendingPaise)} back`, why: "The customer has paid this. Send it from your bank or UPI app, then record it under Payment." };
  if (canStillArrive(o)) return { title: "If the money still arrives", why: `${isLapsedUpi(o) ? "Cancelled because the time to pay ended." : "This order was cancelled."} If exactly ${rupees(o.pricing.totalPaise)} reached your account, record it here.` };
  return null;
}

const canStillArrive = (o: PlainOrder) => o.status === "cancelled" && o.paymentMethod === "upi" && ["verification_pending", "void", "awaiting_payment"].includes(o.paymentStatus);

export default async function AdminOrder({ params }: PageProps<"/admin/orders/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!ObjectId.isValid(id)) notFound();
  await lapseIfDue(id);
  const doc = await C.orders.findOne({ _id: new ObjectId(id) });
  if (!doc) notFound();
  const o = plain(doc);
  const [events, customer, batch, variants, settings] = await Promise.all([
    C.paymentEvents.find({ orderId: doc._id }).sort({ at: 1 }).toArray(),
    C.users.findOne({ _id: new ObjectId(o.userId) }, { projection: { name: 1, phoneNumber: 1 } }).catch(() => null),
    doc.delivery.batchId ? C.deliveryBatches.findOne({ _id: doc.delivery.batchId }) : null,
    ["confirmed", "packing"].includes(o.status) ? C.variants.find({ active: true }).project<{ _id: ObjectId; label: string; productId: ObjectId; pricePaise: number; available: number }>({ label: 1, productId: 1, pricePaise: 1, available: 1 }).toArray() : [],
    loadSettings(),
  ]);
  const products = variants.length ? await C.products.find({ _id: { $in: variants.map((v) => v.productId) } }, { projection: { name: 1 } }).toArray() : [];
  const photos = [
    ...o.delivery.attempts.map((a) => [deliveryPhoto(a.photoFileId, a.at), `Missed on ${fmtDate(a.at)}`]),
    [deliveryPhoto(o.delivery.photoFileId, o.delivery.deliveredAt), "Delivered"],
  ].filter((x): x is [string, string] => !!x[0]);
  const proof = o.upi?.proofFileId ? signFileUrl(o.upi.proofFileId) : null;
  const refundable = o.amountReceivedPaise - o.refundedPaise - o.refundPendingPaise;
  const sameRef = o.upi?.reference ? await C.orders.find({ "upi.reference": o.upi.reference, _id: { $ne: doc._id } }, { projection: { number: 1 } }).limit(5).toArray() : [];
  const phone = o.address.phone.replace(/\D/g, "");
  // yyyy-mm-dd in India time, `n` days from today, for one-tap rescheduling
  const day = (n: number) => toIstInput(new Date(nowMs() + n * 86400_000)).slice(0, 10);
  const mapUrl = o.address.lat != null ? `https://www.google.com/maps/search/?api=1&query=${o.address.lat},${o.address.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLines(o.address).slice(1).join(", "))}`;
  const slip = `/admin/orders/${id}/packing`;
  const step = nextStep(o, batch?.partnerName);
  const noBill = ["placed", "cancelled"].includes(o.status);
  const swapping = o.substitution?.status === "pending";
  const callPartner = batch && (
    <a href={`tel:+${batch.partnerPhone.replace(/\D/g, "")}`} className={`${contact} bg-cream-200`}>
      <Icon name="phone" className="size-4" /> Call the partner
    </a>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/admin/orders" className="mb-0 flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700">
        ← Orders
      </Link>
      <div className="space-y-3 md:flex md:items-start md:justify-between md:gap-3 md:space-y-0">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Order #{o.number}</h1>
          <p className="font-medium break-words text-ink-900">{o.address.name}</p>
          <p className="text-sm text-ink-500">
            Placed {fmtDate(o.createdAt)}
            {o.expectedBy && !["delivered", "cancelled"].includes(o.status) && <span className="block md:inline"> <span className="max-md:hidden">· </span>Deliver by {fmtDate(o.expectedBy)}</span>}
          </p>
        </div>
        {/* the papers stay here at every stage: a slip is wanted again long after the packing is done */}
        <div className="grid shrink-0 grid-cols-2 gap-2">
          <ButtonLink variant="secondary" href={slip} className={cx("gap-2", noBill && "col-span-2")}>
            <Icon name="box" className="size-5" /> Packing slip
          </ButtonLink>
          {!noBill && (
            <ButtonLink variant="secondary" href={`/admin/orders/${id}/bill`} className="gap-2">
              <Icon name="receipt" className="size-5" /> Bill
            </ButtonLink>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-[var(--radius-card)] bg-white p-4 shadow-[var(--shadow-card)] md:flex md:gap-x-10">
        {standing(o, !!batch).map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="text-xs text-ink-500">{s.label}</dt>
            <dd className="mt-1">
              <Badge tone={s.tone} className="max-w-full break-words whitespace-normal!">
                {s.value}
              </Badge>
            </dd>
          </div>
        ))}
      </dl>
      {o.status === "cancelled" && o.cancelReason && <Notice tone="bad">Cancelled: {o.cancelReason}</Notice>}
      {o.exception && <Notice tone="bad" title="Needs attention">{o.exception}</Notice>}
      {sameRef.length > 0 && (
        <Notice tone="bad" title="Same UPI transaction ID on another order">
          {o.upi?.reference} is also on {sameRef.map((x) => x.number).join(", ")}. Check that the money really arrived for this order before verifying.
        </Notice>
      )}
      {o.stock === "released" && o.status === "placed" && <Notice tone="warn">The stock hold for this order expired. Stock will be re-checked when you accept it.</Notice>}
      {o.substitution?.status === "rejected" && <Notice tone="warn">The customer declined the proposed substitution. Call them, or cancel and refund.</Notice>}

      {/* on a phone: what to do, the items, who and where, then the records. On a computer the people sit beside them. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <div className="space-y-4">
          {step && (
            <Card className="space-y-3 border-2 border-burgundy-700 p-4">
              <div>
                <p className="text-xs font-semibold text-burgundy-700">Next step</p>
                <h2 className="text-xl font-semibold break-words text-ink-900">{step.title}</h2>
                <p className="mt-1 text-sm text-ink-700">{step.why}</p>
              </div>
              {swapping && o.substitution && (
                <>
                  <p className="text-sm text-ink-500">
                    Sent {fmtDate(o.substitution.proposedAt)}{o.substitution.note ? `: “${o.substitution.note}”` : ""}
                  </p>
                  <ItemList items={o.substitution.items} />
                  <Bill p={o.substitution.pricing} />
                  <ActionButton block variant="secondary" action={withdrawSub.bind(null, o._id)}>
                    Take it back
                  </ActionButton>
                </>
              )}
              {isUnconfirmedUpi(o) && (
                <>
                <p className="text-sm">
                  {o.paymentStatus === "verification_pending" ? (
                    <>The customer says they paid, {fmtDate(o.upi?.submittedAt)}{o.upi?.reference && <>, UTR <b className="font-mono">{o.upi.reference}</b></>}.</>
                  ) : (
                    <>The customer hasn’t said they paid{o.paymentDeadline ? ` (time to pay ends ${fmtDate(o.paymentDeadline)})` : ""}.</>
                  )}
                </p>
                {proof && (
                  <a href={proof} target="_blank" rel="noopener" className="text-sm font-semibold text-burgundy-700 underline">
                    View customer’s screenshot (link expires in 10 min)
                  </a>
                )}
                <UpiDecision o={o} />
                <p className="text-xs text-ink-500">Confirming starts the {settings.delivery.windowHours}-hour delivery window.</p>
                </>
              )}
              {canStillArrive(o) && <UpiDecision o={o} />}
              {o.status === "placed" && (o.paymentStatus === "paid" || o.paymentStatus === "cod_due") && (
                <ActionButton block size="lg" action={acceptOrder.bind(null, o._id)} variant="success">
                  Accept order
                </ActionButton>
              )}
              {o.status === "confirmed" && !swapping && (
                <ActionButton block size="lg" action={beginPacking.bind(null, o._id)} to={slip}>
                  Start packing
                </ActionButton>
              )}
              {o.status === "packing" && !swapping && (
                <div className="grid grid-cols-1 gap-2">
                  <ButtonLink block size="lg" href={slip}>
                    Continue packing
                  </ButtonLink>
                  <ActionButton block action={orderReady.bind(null, o._id)} variant="secondary" confirm={{ title: "Is the order packed and checked?", body: "The packs come off your stock now, earliest expiry first.", yes: "Yes, it’s ready", no: "Not yet" }}>
                    Mark ready for dispatch
                  </ActionButton>
                </div>
              )}
              {["ready_for_dispatch", "rescheduled"].includes(o.status) && !batch && (
                <ButtonLink block size="lg" href="/admin/delivery">
                  Assign to a delivery batch
                </ButtonLink>
              )}
              {callPartner && ["ready_for_dispatch", "rescheduled", "out_for_delivery"].includes(o.status) && <div className="grid text-sm">{callPartner}</div>}
              {o.status === "out_for_delivery" && (
                <>
                  {o.delivery.code && (
                    <p className="rounded-xl bg-cream-100 px-4 py-3 text-sm text-ink-700">
                      Delivery code <b className="ml-1 font-mono text-xl tracking-widest text-ink-900">{o.delivery.code}</b>
                      <span className="mt-1 block">The customer gives it to the partner at the door. Read it to them if they call.</span>
                      <span className="mt-1 block">{o.delivery.codeSentAt ? `Sent to their phone by WhatsApp or SMS, ${fmtDate(o.delivery.codeSentAt)}.` : "Not sent to their phone. They see it on their order page."}</span>
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-2">
                    <Disclosure block label="Mark it delivered yourself" draft={`delivered:${o._id}`}>
                  <ActionForm draft={`delivered:${o._id}`} action={adminDelivered.bind(null, o._id)} className="space-y-2">
                    {o.paymentMethod === "cod" && o.paymentStatus === "cod_due" && (
                      <>
                        <Choice label="Collected by" name="method" defaultValue="cash" options={[["cash", "Cash"], ["upi", "UPI"]]} />
                        <Input name="amount" defaultValue={(o.pricing.totalPaise / 100).toFixed(2)} aria-label="Amount collected" />
                        <Input name="reference" placeholder="UPI ref (if UPI)" />
                      </>
                    )}
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="confirm" required /> The customer received the order
                    </label>
                    <Button size="sm" variant="success">
                      Confirm delivered
                    </Button>
                  </ActionForm>
                    </Disclosure>
                    <Disclosure block label="It couldn’t be delivered" draft={`missed:${o._id}`}>
                  <ActionForm draft={`missed:${o._id}`} action={adminFailed.bind(null, o._id)} className="space-y-2">
                    <Choice label="What happened?" name="reason" options={FAILURE_REASONS.map((r) => [r, r] as const)} />
                    <Input name="note" aria-label="Note" placeholder="Note" />
                    <Button size="sm" variant="danger">
                      Record failed attempt
                    </Button>
                  </ActionForm>
                    </Disclosure>
                  </div>
                </>
              )}
              {o.status === "delivery_failed" && (
              <ActionForm draft={`reschedule:${o._id}`} action={reschedule.bind(null, o._id)} className="flex flex-wrap items-end gap-2">
                <Field label="New day">
                  <Input type="date" name="date" min={day(0)} required />
                </Field>
                <QuickPick name="date" options={[["Today", day(0)], ["Tomorrow", day(1)], ["Day after", day(2)]]} />
                <Input name="note" aria-label="Note about the new day" placeholder="Agreed with customer…" className="md:max-w-xs" />
                <Button className="max-md:w-full">Set the new day</Button>
              </ActionForm>
              )}
              {o.paymentStatus === "refund_pending" && ["delivered", "cancelled"].includes(o.status) && (
                <a href="#payment" className={`${contact} w-full bg-cream-200 text-sm`}>
                  Go to Payment
                </a>
              )}
            </Card>
          )}

          <Card className="p-4">
            <h2 className="mb-1 font-semibold">Items</h2>
            {o.customerNote && (
              <p className="mt-2 mb-1 rounded-r-xl border-l-4 border-saffron-400 bg-saffron-50 px-3 py-2 text-sm break-words">
                <b>Customer’s note:</b> {o.customerNote}
              </p>
            )}
            <ItemList items={o.items} />
            <div className="mt-2 border-t border-cream-200 pt-2">
              <Bill p={o.pricing} />
            </div>
            {["confirmed", "packing"].includes(o.status) && !swapping && (
              <div id="change" className="mt-4">
              <Disclosure block label="Item missing? Suggest a change" draft={`swap:${o._id}`}>
                <ActionForm draft={`swap:${o._id}`} action={proposeSub.bind(null, o._id)} resetOnSuccess className="space-y-2 text-sm">
                  <p className="text-ink-500">Change quantities (0 removes) or pick a replacement. The customer must approve before anything changes.</p>
                  {o.items.map((it, i) => (
                    <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_90px_minmax(0,1fr)]">
                      <span className="self-center">
                        {it.name} ({it.variantLabel})
                      </span>
                      <Input name={`qty_${i}`} type="number" min={0} max={24} defaultValue={it.qty} aria-label={`Quantity for ${it.name}`} />
                      <Select name={`variant_${i}`} defaultValue="" aria-label={`Replacement for ${it.name}`}>
                        <option value="">Keep this product</option>
                        {variants
                          .filter((v) => v.available > 0)
                          .map((v) => (
                            <option key={String(v._id)} value={String(v._id)}>
                              {products.find((p) => p._id.equals(v.productId))?.name} — {v.label} — {rupees(v.pricePaise)} ({v.available} free)
                            </option>
                          ))}
                      </Select>
                    </div>
                  ))}
                  <Input name="note" aria-label="Message to the customer" placeholder="Message to customer (e.g. 500 g out of stock, 2 × 250 g instead)" />
                  <Button size="sm">Send for approval</Button>
                </ActionForm>
              </Disclosure>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Card className="space-y-1 p-4 text-sm">
            <h2 className="text-base font-semibold">Customer</h2>
            {addressLines(o.address).map((l) => (
              <p key={l} className="break-words">{l}</p>
            ))}
            {o.address.instructions && <p className="text-ink-500">“{o.address.instructions}”</p>}
            {/* only when someone else ordered it */}
            {customer && (customer.name !== o.address.name || customer.phoneNumber !== o.address.phone) && (
              <p className="text-xs text-ink-500">
                Ordered by {customer.name} ({fmtPhone(customer.phoneNumber)})
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <a href={`tel:+${phone}`} className={`${contact} bg-cream-200`}>
                <Icon name="phone" className="size-4" /> Call
              </a>
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hello from ${settings.businessName} about your order ${o.number}.`)}`} target="_blank" rel="noopener" className={`${contact} bg-leaf-100 text-leaf-700`}>
                <Icon name="whatsapp" className="size-4" /> WhatsApp
              </a>
              <a href={mapUrl} target="_blank" rel="noopener" className={`${contact} bg-cream-200`}>
                <Icon name="pin" className="size-4" /> Map
              </a>
              <Link href={`/admin/customers/${o.userId}`} className={`${contact} bg-cream-200`}>
                <Icon name="user" className="size-4" /> Profile
              </Link>
            </div>
            <div className="pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">WhatsApp updates</h3>
              <ul className="mt-1.5 space-y-1.5">
                {orderUpdateMessages(o, settings.businessName, `${siteUrl}/orders/${o._id}`).map((m) => (
                  <li key={m.label}>
                    <a href={`https://wa.me/${phone}?text=${encodeURIComponent(m.text)}`} target="_blank" rel="noopener" className="block rounded-xl bg-leaf-50 px-3 py-2 hover:bg-leaf-100">
                      <span className="flex items-center gap-1.5 font-semibold text-leaf-700">
                        <Icon name="whatsapp" className="size-4" /> {m.label}
                      </span>
                      <span className="line-clamp-2 text-xs text-ink-500">{m.text}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          {(batch || o.delivery.attempts.length > 0 || o.delivery.withoutCode) && (
            <Card className="space-y-2 p-4 text-sm">
              <h2 className="text-base font-semibold">Delivery</h2>
              {batch && (
                <>
                  <p>
                    <b>{batch.partnerName}</b> · {fmtPhone(batch.partnerPhone)}
                    {batch.partnerType === "temporary" && <span className="block text-ink-500">Temporary partner</span>}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <a href={`tel:+${batch.partnerPhone.replace(/\D/g, "")}`} className={`${contact} bg-cream-200`}>
                      <Icon name="phone" className="size-4" /> Call
                    </a>
                    <Link href={`/admin/delivery/${batch._id}`} className={`${contact} bg-cream-200`}>
                      <Icon name="truck" className="size-4" /> {batch.code}
                    </Link>
                  </div>
                </>
              )}
              {o.delivery.withoutCode && <p className="text-saffron-700">Handed over without the delivery code. The partner wrote: “{o.delivery.note}”</p>}
              {o.delivery.attempts.map((a, i) => (
                <p key={i} className="text-danger-600">
                  Attempt {fmtDate(a.at)}: {a.reason}
                  {a.note ? ` (${a.note})` : ""}
                </p>
              ))}
              {photos.length > 0 && (
                <ul className="grid grid-cols-2 gap-2">
                  {photos.map(([src, what]) => (
                    <li key={src}>
                      <a href={src} target="_blank" rel="noopener" className="block text-center font-semibold text-burgundy-700">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a short-lived link: the image optimiser can't fetch it */}
                        <img src={src} alt="" className="aspect-square w-full rounded-xl bg-cream-100 object-contain" />
                        {what}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-4 lg:col-start-1 lg:row-start-2">
          <Card className="p-4" id="payment">
            <h2 className="mb-2 font-semibold">Payment</h2>
            {o.paymentStatus === "cod_due" && (
              <p className="mb-2 text-sm">
                <b>{rupees(o.pricing.totalPaise)}</b> to collect on delivery.
              </p>
            )}
            {events.length ? (
              <ul className="space-y-1 text-sm">
                {events.map((e) => (
                  <li key={String(e._id)} className="flex justify-between gap-2 border-b border-cream-100 py-1 last:border-0">
                    <span>
                      {e.type.replace(/_/g, " ")}
                      {e.reference ? ` · ${e.reference}` : ""}
                      {e.note ? ` · ${e.note}` : ""}
                      <span className="block text-xs text-ink-500">
                        {fmtDate(e.at)} · {e.byRole} {e.by.slice(-6)}
                      </span>
                    </span>
                    <span className="tabular-nums">{e.amountPaise ? rupees(e.amountPaise) : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              o.paymentStatus !== "cod_due" && <p className="text-sm text-ink-500">Nothing recorded yet.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {refundable > 0 && ["paid", "collection_recorded", "partially_refunded"].includes(o.paymentStatus) && (
                <Disclosure label="Start a refund" draft={`refund:${o._id}`}>
                  <ActionForm draft={`refund:${o._id}`} action={refundStart.bind(null, o._id)} resetOnSuccess className="space-y-2">
                    <Input name="amount" placeholder={`Up to ${(refundable / 100).toFixed(2)}`} required inputMode="decimal" />
                    <Input name="reason" placeholder="Reason (e.g. damaged item)" required />
                    <QuickPick name="reason" options={["Item damaged", "Item missing", "Wrong item", "Order cancelled"]} />
                    <Button size="sm">Open refund</Button>
                  </ActionForm>
                </Disclosure>
              )}
              {o.paymentStatus === "refund_pending" && (
                <Disclosure label={`Complete refund of ${rupees(o.refundPendingPaise)}`} draft={`refunded:${o._id}`} variant="primary">
                  <ActionForm draft={`refunded:${o._id}`} action={refundDone.bind(null, o._id)} confirm={{ title: "Has the money been sent?", body: "Only confirm after the refund has actually left the account.", yes: "Yes, sent" }} className="space-y-2">
                    <input type="hidden" name="expected" value={o.refundPendingPaise} />
                    <Input name="reference" placeholder="Refund UTR / reference" required />
                    <Button size="sm" variant="success">
                      Mark refund completed
                    </Button>
                  </ActionForm>
                </Disclosure>
              )}
            </div>
            {o.cod && (
              <p className="mt-3 text-sm">
                COD: {rupees(o.cod.collectedPaise)} by {o.cod.method} recorded {fmtDate(o.cod.recordedAt)} ·{" "}
                {o.cod.reconciledAt ? <span className="text-leaf-700">settled {fmtDate(o.cod.reconciledAt)}</span> : <span className="font-semibold text-saffron-700">{o.cod.handoverId ? "handed over, not counted yet" : "not yet settled with shop"}</span>}
              </p>
            )}
          </Card>
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Timeline</h2>
            <ol className="space-y-2 text-sm">
              {[...o.timeline].reverse().map((t, i) => (
                <li key={i} className="border-l-2 border-cream-300 pl-3">
                  <p className="font-medium">{t.event}</p>
                  <p className="text-xs text-ink-500">
                    {fmtDate(t.at)}
                    {t.by ? ` · ${t.by}` : ""}
                    {t.note ? ` · ${t.note}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
          <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Internal notes</h2>
            {o.adminNotes.map((n, i) => (
              <p key={i} className="rounded-lg bg-cream-100 px-2 py-1 text-sm">
                {n.text}
                <span className="block text-xs text-ink-500">
                  {n.by} · {fmtDate(n.at)}
                </span>
              </p>
            ))}
            <ActionForm draft={`note:${o._id}`} action={orderNote.bind(null, o._id)} resetOnSuccess className="flex gap-2">
              <Input name="text" placeholder="Add a note" aria-label="Internal note" />
              <Button size="sm" variant="secondary">
                Add
              </Button>
            </ActionForm>
          </Card>
          <p className="text-xs text-ink-500">Status: {ORDER_LABEL[o.status]} · stock {o.stock}</p>
          {canMoveOrder(o.status, "cancelled") && (
              <Disclosure block label="Cancel this order" draft={`cancel:${o._id}`} variant="ghost">
                <ActionForm draft={`cancel:${o._id}`} action={adminCancel.bind(null, o._id)} confirm={{ title: "Cancel this order?", body: "Stock is released; paid amounts move to refund pending.", yes: "Yes, cancel", no: "Keep order", danger: true }} className="space-y-2">
                  <Input name="reason" required placeholder="Reason (shown to the customer)" />
                  <QuickPick name="reason" options={["Customer asked", "Out of stock", "Can't deliver there", "Payment not received"]} />
                  <Button size="sm" variant="danger">
                    Cancel order
                  </Button>
                </ActionForm>
              </Disclosure>
          )}
        </div>
      </div>
    </div>
  );
}
