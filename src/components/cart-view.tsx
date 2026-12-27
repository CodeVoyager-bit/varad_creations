"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { quoteCart, type CartQuote } from "@/app/actions/public";
import { useDraft } from "@/lib/draft";
import { rupees } from "@/lib/money";
import { shownPrice, type ShopProduct } from "@/lib/shop-types";
import { cart, MAX_QTY, useCart, useHydrated, type CartLine, type CartState } from "./cart-store";
import { PackArt, ProductCard } from "./product-card";
import { Button, ButtonLink, cx, EmptyState, Icon, Input, Notice } from "./ui";

/** Server quote for the current cart; refetches when lines or coupon change. */
export function useQuote() {
  const s = useCart();
  const [q, setQ] = useState<CartQuote | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const key = JSON.stringify([s.lines.map((l) => [l.variantId, l.qty]), s.coupon]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!s.lines.length) return;
    const t = setTimeout(
      () =>
        start(async () => {
          try {
            const r = await quoteCart(
              s.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })),
              s.coupon,
            );
            setQ(r);
            setError(!r);
          } catch {
            setError(true);
          }
        }),
      250,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  // keep the prices shown beside each item in step with the server's, on the cart and at checkout
  useEffect(() => {
    q?.lines.forEach((sv) => {
      const local = cart.get().lines.find((l) => l.variantId === sv.variantId);
      if (local && sv.unitPricePaise && local.pricePaise !== sv.unitPricePaise) cart.setQty({ ...local, pricePaise: sv.unitPricePaise, mrpPaise: sv.mrpPaise }, local.qty);
    });
  }, [q]);
  return { s, q: s.lines.length ? q : null, pending, error, retry: () => setTick((x) => x + 1) };
}

export function BillSummary({ q }: { q: CartQuote }) {
  const b = q.quote;
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between">
        <dt className="text-ink-700">Item total (MRP-inclusive prices)</dt>
        <dd className="tabular-nums">{rupees(b.subtotalPaise)}</dd>
      </div>
      {b.discountPaise > 0 && (
        <div className="flex justify-between text-leaf-700">
          <dt>Coupon {b.coupon?.code}</dt>
          <dd className="tabular-nums">−{rupees(b.discountPaise)}</dd>
        </div>
      )}
      {b.discountPaise > 0 && (
        <div className="flex justify-between">
          <dt className="text-ink-700">Subtotal after discount</dt>
          <dd className="tabular-nums">{rupees(b.discountedSubtotalPaise)}</dd>
        </div>
      )}
      <div className="flex justify-between">
        <dt className="text-ink-700">Delivery fee</dt>
        <dd className="tabular-nums">{b.deliveryFeePaise ? rupees(b.deliveryFeePaise) : <span className="font-semibold text-leaf-700">FREE</span>}</dd>
      </div>
      <div className="flex justify-between border-t border-cream-200 pt-2 text-base font-bold">
        <dt>To pay</dt>
        <dd className="tabular-nums">{rupees(b.totalPaise)}</dd>
      </div>
      <p className="text-xs text-ink-500">No handling, packing or platform fees. {b.deliveryFeePaise ? `Delivery is free when the subtotal after discount is ${rupees(q.freeAbovePaise)} or more.` : ""}</p>
    </dl>
  );
}

export function FreeDeliveryBar({ q }: { q: CartQuote }) {
  const left = q.quote.freeDeliveryRemainingPaise;
  const pct = Math.min(100, Math.round((q.quote.discountedSubtotalPaise / q.freeAbovePaise) * 100));
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <p className="text-sm font-medium">
        {left > 0 ? (
          <>
            Add <b>{rupees(left)}</b> more (after discounts) for <b>free delivery</b>
          </>
        ) : (
          <span className="flex items-center gap-1.5 text-leaf-700"><Icon name="gift" className="size-4" /> You’ve unlocked free delivery</span>
        )}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream-200" aria-hidden>
        <div className="h-full rounded-full bg-leaf-600 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function LineRow({ l, issue }: { l: CartLine; issue?: { kind: "unavailable" | "insufficient"; available: number } }) {
  return (
    <li className="flex gap-3 py-3">
      <Link href={`/p/${l.slug}`} className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-[var(--color-tile)]">
        {l.image ? <Image src={l.image} alt="" fill sizes="64px" className="object-contain p-1.5 mix-blend-multiply" /> : <PackArt name={l.name} brand={l.brand} className="size-full" />}
      </Link>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase text-ink-500">{l.brand}</p>
        <p className="truncate font-semibold">{l.name}</p>
        <p className="text-xs text-ink-500">{l.label}</p>
        {issue?.kind === "unavailable" && <p className="mt-1 text-xs font-semibold text-danger-600">Currently unavailable — remove to continue</p>}
        {issue?.kind === "insufficient" && (
          <button className="mt-1 text-xs font-semibold text-saffron-700 underline" onClick={() => cart.setQty(l, issue.available)}>
            Only {issue.available} available — update quantity
          </button>
        )}
      </div>
      <div className="flex flex-col items-end justify-between gap-2">
        <span className="font-semibold tabular-nums">{rupees(l.pricePaise * l.qty)}</span>
        <div className="inline-flex h-11 items-center rounded-xl bg-burgundy-600 text-white" role="group" aria-label={`${l.name} quantity`}>
          <button className="grid h-full w-10 cursor-pointer place-items-center rounded-l-xl active:bg-burgundy-700" onClick={() => cart.setQty(l, l.qty - 1)} aria-label="Decrease quantity">
            <Icon name="minus" className="size-4" />
          </button>
          <span className="min-w-5 text-center text-sm font-bold tabular-nums">{l.qty}</span>
          <button className="grid h-full w-10 cursor-pointer place-items-center rounded-r-xl active:bg-burgundy-700 disabled:opacity-40" disabled={l.qty >= MAX_QTY} onClick={() => cart.setQty(l, l.qty + 1)} aria-label="Increase quantity">
            <Icon name="plus" className="size-4" />
          </button>
        </div>
      </div>
    </li>
  );
}

/**
 * "Complete your order": products not yet in the cart. While free delivery is still out of
 * reach, the ones that would just cover the gap come first.
 */
function Suggestions({ products, s, left }: { products: ShopProduct[]; s: CartState; left?: number }) {
  const inCart = new Set(s.lines.map((l) => l.variantId));
  const pool = products.filter((p) => !p.variants.some((v) => inCart.has(v.id)));
  const list = left
    ? [...pool.filter((p) => shownPrice(p) >= left).sort((a, b) => shownPrice(a) - shownPrice(b)), ...pool.filter((p) => shownPrice(p) < left).sort((a, b) => shownPrice(b) - shownPrice(a))]
    : [...pool].sort((a, b) => Number(b.bestseller) - Number(a.bestseller));
  if (!list.length) return null;
  return (
    <section aria-labelledby="suggest-h" className="pt-2">
      <h2 id="suggest-h" className="mb-2 font-display text-lg font-bold text-ink-900">
        {left ? "Top up for free delivery" : "Complete your order"}
      </h2>
      <ul className="scrollbar-none -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
        {list.slice(0, 10).map((p) => (
          <li key={p.id} className="w-[42%] shrink-0 snap-start sm:w-[30%] lg:w-[23%]">
            <ProductCard p={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CartView({ suggestions = [] }: { suggestions?: ShopProduct[] }) {
  const { s, q, pending, error, retry } = useQuote();
  const [code, setCode] = useState("");
  useDraft("cart-coupon", code, setCode, "");
  const hydrated = useHydrated();
  if (!hydrated) return <div className="h-64" />;
  if (!s.lines.length)
    return <EmptyState title="Your cart is empty" body="Browse our Indori favourites and add a few packs." action={<ButtonLink href="/products">Start shopping</ButtonLink>} />;

  const issues = new Map(q?.lines.filter((l) => l.issue).map((l) => [l.variantId, { kind: l.issue!, available: l.available }]));
  // signed out, a coupon can fail only because we don't know who they are yet, so never block sign-in on it
  const badCoupon = q?.signedIn && q.quote.coupon && !q.quote.coupon.ok ? q.quote.coupon : null;
  const blocked = !q || issues.size > 0 || !!badCoupon;
  const why = error ? "Couldn’t load the latest prices." : issues.size ? "Some items are sold out or short. Update them above to continue." : badCoupon ? `Coupon ${s.coupon}: ${badCoupon.reason}` : null;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_360px] md:items-start">
      <div className="min-w-0 space-y-3">
        {q && <FreeDeliveryBar q={q} />}
        <section className="rounded-2xl bg-white px-4 shadow-[var(--shadow-card)]">
          <ul className="divide-y divide-cream-200">
            {s.lines.map((l) => (
              <LineRow key={l.variantId} l={l} issue={issues.get(l.variantId)} />
            ))}
          </ul>
        </section>
        <Suggestions products={suggestions} s={s} left={q?.quote.freeDeliveryRemainingPaise} />
      </div>
      <aside className="space-y-3 md:sticky md:top-28">
        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="mb-2 font-semibold">Coupon</h2>
          {s.coupon ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-saffron-700">{s.coupon}</p>
                {q?.quote.coupon && <p className={cx("text-xs", q.quote.coupon.ok ? "text-leaf-700" : "text-danger-600")}>{q.quote.coupon.ok ? `You save ${rupees(q.quote.coupon.discountPaise)}` : q.quote.coupon.reason}</p>}
              </div>
              <button className="text-sm font-semibold text-burgundy-700" onClick={() => cart.setCoupon(undefined)}>
                Remove
              </button>
            </div>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                cart.setCoupon(code);
                setCode("");
              }}
            >
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Enter coupon code" aria-label="Coupon code" maxLength={40} />
              <Button variant="secondary" disabled={!code.trim()}>
                Apply
              </Button>
            </form>
          )}
          <p className="mt-2 text-xs text-ink-500">One coupon per order.</p>
        </section>
        <section className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]" aria-busy={pending}>
          <h2 className="mb-2 font-semibold">Bill details</h2>
          {error ? (
            <Notice tone="bad">
              Couldn’t load the latest prices.{" "}
              <button className="font-semibold underline" onClick={retry}>
                Retry
              </button>
            </Notice>
          ) : q ? (
            <BillSummary q={q} />
          ) : (
            <div className="h-28 animate-pulse rounded-xl bg-cream-100" />
          )}
        </section>
        {/* always in reach on phones, above the bottom nav */}
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+var(--safe-bottom))] z-20 border-t border-cream-300 bg-white px-4 py-2 max-md:mb-0 md:static md:border-0 md:bg-transparent md:p-0">
          {why && (
            <p role="status" className={cx("pb-2 text-sm font-medium text-danger-600", error && "md:hidden")}>
              {why}{" "}
              {(error || (badCoupon && !issues.size)) && (
                <button type="button" className="cursor-pointer font-semibold underline" onClick={error ? retry : () => cart.setCoupon(undefined)}>
                  {error ? "Retry" : "Remove it"}
                </button>
              )}
            </p>
          )}
          <div className="flex items-center gap-4">
            {q && (
              <p className="shrink-0 leading-tight md:hidden">
                <span className="block text-xs text-ink-500">To pay</span>
                <b className="text-lg tabular-nums text-ink-900">{rupees(q.quote.totalPaise)}</b>
              </p>
            )}
            <ButtonLink href={q?.signedIn ? "/checkout" : "/login?next=/checkout"} size="lg" block aria-disabled={blocked} className={cx("min-w-0", blocked && "pointer-events-none opacity-50")}>
              {!q ? "Checkout" : q.signedIn ? "Proceed to checkout" : "Sign in to checkout"}
            </ButtonLink>
          </div>
        </div>
        {q && !q.signedIn && <p className="text-center text-xs text-ink-500">Your cart is saved on this device while you sign in.</p>}
      </aside>
    </div>
  );
}
