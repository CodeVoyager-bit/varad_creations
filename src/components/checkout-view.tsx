"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { placeOrderAction } from "@/app/actions/customer";
import { justTyped, useDraft } from "@/lib/draft";
import { rupees } from "@/lib/money";
import { AddressForm, type SavedAddress } from "./address-form";
import { BillSummary, FreeDeliveryBar, useQuote } from "./cart-view";
import { cart, useHydrated } from "./cart-store";
import { DeleteAddress } from "./delete-address";
import { Button, ButtonLink, cx, EmptyState, fmtPhone, Notice, Textarea } from "./ui";

export function CheckoutView({ addresses, user, windowHours, upiMinutes, checkTime, upiReady, paused }: { addresses: SavedAddress[]; user: { name: string; phone?: string }; windowHours: number; upiMinutes: number; checkTime?: string; upiReady: boolean; paused: boolean }) {
  const router = useRouter();
  const { s, q, error, retry, pending: quoting } = useQuote();
  const usual = { addressId: addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id, method: upiReady ? ("upi" as const) : ("cod" as const), note: "" };
  const [addressId, setAddressId] = useState(usual.addressId);
  // the server draws nothing here before the cart is known, so the device's own memory can be asked straight away
  const [adding, setAdding] = useState(() => !addresses.length || justTyped("address:new"));
  const [method, setMethod] = useState<"upi" | "cod">(usual.method);
  const [note, setNote] = useState("");
  const draft = useDraft<{ addressId?: string; method: "upi" | "cod"; note: string }>(
    "checkout",
    { addressId, method, note },
    (d) => {
      if (d.addressId && addresses.some((a) => a.id === d.addressId)) setAddressId(d.addressId);
      setMethod(d.method);
      setNote(d.note);
    },
    usual,
    24 * 60, // a note about today's order must not turn up on next week's
  );
  const [err, setErr] = useState("");
  const [placing, start] = useTransition();

  const hydrated = useHydrated();
  if (!hydrated) return <div className="h-64" />;
  if (!s.lines.length) return <EmptyState title="Your cart is empty" action={<ButtonLink href="/products">Start shopping</ButtonLink>} />;

  const issues = q?.lines.some((l) => l.issue) || (q?.quote.coupon && !q.quote.coupon.ok);

  function place() {
    if (!q || !addressId) return;
    setErr("");
    start(async () => {
      const r = await placeOrderAction({
        idempotencyKey: cart.orderKey(),
        items: s.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })),
        couponCode: s.coupon,
        addressId,
        paymentMethod: method,
        expectedTotalPaise: q.quote.totalPaise,
        customerNote: note || undefined,
      }).catch((e) => {
        if (!(e instanceof TypeError) && navigator.onLine) throw e;
        return { ok: false as const, error: "No connection. Tap the button again when you're back online — it won't create a second order.", code: "offline" };
      });
      if (!r.ok) {
        setErr(r.error);
        if (["price_changed", "cart_changed", "coupon"].includes(r.code ?? "")) retry();
        return;
      }
      cart.clear();
      draft.startOver();
      router.replace(`/orders/${r.orderId}?placed=1`);
    });
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_360px] md:items-start">
      <div className="space-y-4">
        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="mb-3 font-semibold">1. Delivery address</h2>
          {!adding && (
            <div className="space-y-2">
              {addresses.map((a) => (
                <div key={a.id} className={cx("flex flex-wrap items-start rounded-xl border-2", a.id === addressId ? "border-burgundy-600 bg-burgundy-50/50" : "border-cream-200")}>
                  <label className="flex min-w-0 flex-1 cursor-pointer gap-3 p-3 pr-1">
                    <input type="radio" name="address" className="mt-1 shrink-0 accent-burgundy-600" checked={a.id === addressId} onChange={() => setAddressId(a.id)} />
                    <span className="min-w-0 break-words text-sm">
                      <b className="block text-base">{a.label}</b>
                      <span className="block text-ink-700">
                        {a.flat}, {a.building}, {a.street}
                        {a.landmark ? `, near ${a.landmark}` : ""}, {a.city} {a.pincode}
                      </span>
                      <span className="block text-ink-500">
                        {a.name} · <span className="whitespace-nowrap">{fmtPhone(a.phone)}</span>
                      </span>
                    </span>
                  </label>
                  <DeleteAddress
                    a={a}
                    iconOnly
                    className="m-1"
                    onDeleted={() => {
                      const left = addresses.filter((x) => x.id !== a.id);
                      if (a.id === addressId) setAddressId(left[0]?.id);
                      if (!left.length) setAdding(true);
                      router.refresh();
                    }}
                  />
                </div>
              ))}
              <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
                + Add a new address
              </Button>
            </div>
          )}
          {adding && (
            <AddressForm
              defaultName={user.name}
              defaultPhone={user.phone}
              onCancel={addresses.length ? () => setAdding(false) : undefined}
              onSaved={(id) => {
                setAddressId(id);
                setAdding(false);
                router.refresh(); // server re-sends the saved list
              }}
            />
          )}
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="mb-3 font-semibold">2. Payment method</h2>
          <div className="space-y-2">
            {upiReady && (
            <label className={cx("flex cursor-pointer gap-3 rounded-xl border-2 p-3", method === "upi" ? "border-burgundy-600 bg-burgundy-50/50" : "border-cream-200")}>
              <input type="radio" name="pay" className="mt-1 accent-burgundy-600" checked={method === "upi"} onChange={() => setMethod("upi")} />
              <span className="text-sm">
                <b>UPI</b> (Google Pay, PhonePe, Paytm or any other)
                <span className="block text-ink-500">We take a few paise off your total so we can tell which payment is yours.</span>
                {method === "upi" && (
                  <span className="mt-2 block space-y-1 text-ink-900">
                    <span className="block">
                      <b>1.</b> Pay in your UPI app within {upiMinutes} minutes.
                    </span>
                    <span className="block">
                      <b>2.</b> Come back here and tap <b>“I’ve paid”</b>.
                    </span>
                    <span className="block">
                      <b>3.</b> We check it and confirm your order. This usually takes {checkTime}.
                    </span>
                  </span>
                )}
              </span>
            </label>
            )}
            <label className={cx("flex cursor-pointer gap-3 rounded-xl border-2 p-3", method === "cod" ? "border-burgundy-600 bg-burgundy-50/50" : "border-cream-200")}>
              <input type="radio" name="pay" className="mt-1 accent-burgundy-600" checked={method === "cod"} onChange={() => setMethod("cod")} />
              <span className="text-sm">
                <b>Cash on delivery</b>
                <span className="block text-ink-500">Pay {q ? rupees(q.quote.totalPaise) : "the order total"} in cash or by UPI to our delivery partner. No extra COD fee.</span>
              </span>
            </label>
          </div>
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="mb-2 font-semibold">3. Note for the shop (optional)</h2>
          <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything we should know about this order?" />
        </section>
      </div>

      <aside className="space-y-3 md:sticky md:top-28">
        {q && <FreeDeliveryBar q={q} />}
        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="mb-2 font-semibold">Order summary</h2>
          <ul className="mb-3 space-y-1 text-sm">
            {s.lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-2">
                <span className="truncate">
                  {l.qty} × {l.name} <span className="text-ink-500">({l.label})</span>
                </span>
                <span className="tabular-nums">{rupees(l.qty * l.pricePaise)}</span>
              </li>
            ))}
          </ul>
          {error ? (
            <Notice tone="bad">
              Couldn’t load prices.{" "}
              <button className="underline" onClick={retry}>
                Retry
              </button>
            </Notice>
          ) : q ? (
            <BillSummary q={q} />
          ) : (
            <div className="h-28 animate-pulse rounded-xl bg-cream-100" />
          )}
        </section>
        <p className="text-xs text-ink-500">
          Delivery within {windowHours} hours of order confirmation. {method === "upi" ? "For UPI, we confirm once we see your payment." : "COD orders are confirmed by the shop after you place them."}
        </p>
        {/* stays reachable above the bottom nav on phones */}
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+var(--safe-bottom))] z-20 border-t border-cream-300 bg-cream-50/95 px-4 py-2 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
          {issues && (
            <Notice tone="warn">
              {q?.quote.coupon && !q.quote.coupon.ok ? `Coupon ${cart.get().coupon}: ${q.quote.coupon.reason}` : "Some items are no longer available in the quantity you chose."}{" "}
              <Link href="/cart" className="font-semibold underline">
                Review your cart
              </Link>
            </Notice>
          )}
          {err && <Notice tone="bad">{err}</Notice>}
          <Button size="lg" block onClick={place} disabled={paused || placing || quoting || !q || !addressId || adding || !!issues}>
            {paused ? "Not taking orders right now" : adding || !addressId ? "Save your address to continue" : placing ? (method === "upi" ? "Opening payment…" : "Placing order…") : `${method === "upi" ? "Continue to pay" : "Place order"}${q ? ` · ${rupees(q.quote.totalPaise)}` : ""}`}
          </Button>
        </div>
      </aside>
    </div>
  );
}
