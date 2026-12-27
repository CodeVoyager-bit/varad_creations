import Link from "next/link";
import { clarifyPayment, noPayment, verifyPayment } from "@/app/actions/admin";
import { rupees } from "@/lib/money";
import { isLapsedUpi, isUnconfirmedUpi } from "@/lib/order-rules";
import { signFileUrl } from "@/server/storage";
import { ActionForm, Disclosure } from "./admin-ui";
import { type PlainOrder, StatusBadges } from "./order-bits";
import { Button, Field, fmtDate, fmtPhone, Input, Textarea } from "./ui";

/** One tap for "this exact amount is in the account"; `reopen` for an order whose payment window had ended. */
function MoneyReceived({ o, reopen, children, variant = "success" }: { o: PlainOrder; reopen?: boolean; children: React.ReactNode; variant?: "success" | "secondary" }) {
  const amount = rupees(o.pricing.totalPaise);
  return (
    <ActionForm
      className="max-md:w-full"
      action={verifyPayment.bind(null, o._id)}
      confirm={
        o.status === "cancelled" && !reopen
          ? { title: `Record ${amount} and open a refund?`, body: `For cancelled order ${o.number}. Only if you have seen the money in the account.`, yes: "Yes, refund it" }
          : { title: `Have you seen exactly ${amount} in the account?`, body: `Order ${o.number} will be confirmed.`, yes: "Yes, confirm order" }
      }
    >
      <input type="hidden" name="amount" value={(o.pricing.totalPaise / 100).toFixed(2)} />
      <input type="hidden" name="accept" value="on" />
      {reopen && <input type="hidden" name="reopen" value="on" />}
      <Button size="sm" variant={variant} className="max-md:w-full">
        {children}
      </Button>
    </ActionForm>
  );
}

/** What the admin can do about a UPI order's money, for the payments list and the order page. */
export function UpiDecision({ o }: { o: PlainOrder }) {
  const amount = rupees(o.pricing.totalPaise);
  const checking = o.paymentStatus === "verification_pending";
  if (isUnconfirmedUpi(o))
    return (
      <div className="flex flex-wrap items-start gap-2">
        <MoneyReceived o={o}>{amount} received, confirm order</MoneyReceived>
        {checking && (
          <Disclosure block label="Not received" draft={`ask:${o._id}`}>
            <ActionForm draft={`ask:${o._id}`} action={clarifyPayment.bind(null, o._id)} className="space-y-2">
              <Textarea name="message" aria-label="Message to the customer" required defaultValue={`We couldn't find ${amount} in our account. Please check in your UPI app that it was sent, and add the transaction ID (UTR) or a screenshot. If it didn't go through, please pay again here.`} />
              <Button size="sm">Ask the customer</Button>
            </ActionForm>
          </Disclosure>
        )}
        <Disclosure block label="Different amount or UTR" draft={`paid:${o._id}`} variant="ghost">
          <ActionForm draft={`paid:${o._id}`} action={verifyPayment.bind(null, o._id)} className="space-y-2">
            <input type="hidden" name="accept" value="on" />
            <Field label="Amount received (₹)" hint={o.pricing.roundOffPaise ? `Up to ${rupees(o.pricing.totalPaise + o.pricing.roundOffPaise)} is accepted, for a customer who rounded it.` : undefined}>
              <Input name="amount" defaultValue={(o.pricing.totalPaise / 100).toFixed(2)} inputMode="decimal" required />
            </Field>
            <Field label="UTR in the bank statement" hint="Saved with the order, so the same payment can't confirm another one.">
              <Input name="reference" defaultValue={o.upi?.reference} autoComplete="off" />
            </Field>
            <Button size="sm" variant="success">
              Received, confirm order
            </Button>
          </ActionForm>
        </Disclosure>
      </div>
    );
  if (o.status !== "cancelled" || o.paymentMethod !== "upi" || !["verification_pending", "void", "awaiting_payment"].includes(o.paymentStatus)) return null;
  return (
    <div className="flex flex-wrap items-start gap-2">
      {isLapsedUpi(o) && (
        <MoneyReceived o={o} reopen>
          {amount} received, bring order back
        </MoneyReceived>
      )}
      <MoneyReceived o={o} variant="secondary">
        {amount} received, refund it
      </MoneyReceived>
      {checking && (
        <ActionForm action={noPayment.bind(null, o._id)} confirm={{ title: `${amount} did not arrive?`, body: `Only after you have checked the account for order ${o.number}.`, yes: "Yes, not received" }}>
          <Button size="sm" variant="ghost">
            Not received
          </Button>
        </ActionForm>
      )}
    </div>
  );
}

/** One UPI order as the shop checks it against the account: the amount first, because that is what the bank shows. */
export function UpiRow({ o, sameAmount }: { o: PlainOrder; sameAmount?: boolean }) {
  return (
    <li className="space-y-2 border-b border-cream-200 py-3 last:border-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xl font-bold tabular-nums text-ink-900">{rupees(o.pricing.totalPaise)}</p>
          <p className="text-sm">
            <Link href={`/admin/orders/${o._id}`} className="font-semibold text-burgundy-700 hover:underline">
              #{o.number}
            </Link>{" "}
            · {o.address.name} · {fmtPhone(o.address.phone)}
          </p>
          <p className="text-xs text-ink-500">
            {o.upi?.submittedAt ? `Says paid ${fmtDate(o.upi.submittedAt)}` : `Ordered ${fmtDate(o.createdAt)}, hasn’t said they paid`}
            {o.upi?.reference && (
              <>
                {" "}
                · UTR <b className="font-mono">{o.upi.reference}</b>
              </>
            )}
            {o.upi?.proofFileId && (
              <>
                {" "}
                ·{" "}
                <a href={signFileUrl(o.upi.proofFileId)} target="_blank" rel="noopener" className="font-semibold text-burgundy-700 underline">
                  Screenshot
                </a>
              </>
            )}
          </p>
        </div>
        <StatusBadges o={o} />
      </div>
      {sameAmount && <p className="text-xs font-medium text-saffron-700">Another open order has this same amount. Match the UTR, time or payer’s name before confirming.</p>}
      <UpiDecision o={o} />
    </li>
  );
}
