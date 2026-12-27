"use client";
import { useState, useTransition } from "react";
import { notifyWhenBack } from "@/app/actions/customer";
import { percentOff, rupees } from "@/lib/money";
import { shownPack, type ShopProduct } from "@/lib/shop-types";
import Link from "next/link";
import { cart, qtyOf, useCart } from "./cart-store";
import { flyToCart } from "./fly-to-cart";
import { Stepper } from "./product-card";
import { PushSwitch } from "./push-switch";
import { Badge, cx, Icon, offline } from "./ui";

export function BuyBox({ p, discontinued, whatsapp }: { p: ShopProduct; discontinued: boolean; whatsapp?: string }) {
  const [picked, setVid] = useState(shownPack(p).id);
  // the picked pack may be taken off sale while this page is open
  const v = p.variants.find((x) => x.id === picked) ?? shownPack(p);
  const vid = v.id;
  const off = percentOff(v.mrpPaise, v.pricePaise);
  return (
    <div className="space-y-4">
      {p.variants.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-700">Pack size</legend>
          <div className="flex flex-wrap gap-2">
            {p.variants.map((x) => (
              <label
                key={x.id}
                className={cx(
                  "cursor-pointer rounded-xl border-2 px-3 py-2 text-sm",
                  x.id === vid ? "border-burgundy-600 bg-burgundy-50" : "border-cream-300 bg-white",
                  !x.inStock && "opacity-60",
                )}
              >
                <input type="radio" name="variant" value={x.id} checked={x.id === vid} onChange={() => setVid(x.id)} className="sr-only" />
                <span className="block font-semibold">{x.label}</span>
                <span className="text-ink-500">{rupees(x.pricePaise)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-2xl font-bold">{rupees(v.pricePaise)}</span>
          {off > 0 && (
            <>
              <span className="text-ink-500">
                MRP <s>{rupees(v.mrpPaise)}</s>
              </span>
              <Badge tone="good">{off}% below MRP</Badge>
            </>
          )}
        </p>
        <p className="text-xs text-ink-500">MRP inclusive of all taxes{v.unitPrice ? ` · Unit price ${v.unitPrice}` : ""}</p>
        {off > 0 && v.lowest30Paise != null && <p className="text-xs text-ink-500">Lowest price in the last 30 days: {rupees(v.lowest30Paise)}</p>}
      </div>
      {discontinued ? (
        <Badge tone="bad">Discontinued</Badge>
      ) : (
        <div className="space-y-2">
          <p className={cx("flex items-center gap-1.5 text-sm font-semibold", v.inStock ? "text-leaf-700" : "text-danger-600")}>
            <span aria-hidden className={cx("size-2 rounded-full", v.inStock ? "bg-leaf-600" : "bg-danger-600")} />
            {v.inStock ? (v.fewLeft ? `In stock — only ${v.fewLeft} left` : "In stock") : "Out of stock"}
          </p>
          <AddToCart p={p} v={v} />
          {!v.inStock && <NotifyMe key={v.id} variantId={v.id} slug={p.slug} />}
          {!v.inStock && whatsapp && (
            <a
              href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hi! When will ${p.brand.name} ${p.name} (${v.label}) be back in stock?`)}`}
              target="_blank"
              rel="noopener"
              className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-leaf-600/40 bg-white px-4 font-semibold text-leaf-700 hover:bg-leaf-50 sm:max-w-sm"
            >
              <Icon name="whatsapp" className="size-5" /> Ask on WhatsApp when it’s back
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/** Out of stock: leave a request the shop sees on its inventory page (signs in first if needed). */
function NotifyMe({ variantId, slug }: { variantId: string; slug: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Awaited<ReturnType<typeof notifyWhenBack>> | ReturnType<typeof offline> | null>(null);
  if (result?.ok)
    return (
      <div className="space-y-2 sm:max-w-sm">
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-leaf-50 px-4 py-3 text-sm font-medium text-leaf-700">
          <Icon name="check" className="size-4" /> Done — we’ll message you when it’s back in stock.
        </p>
        {result.pushKey && <PushSwitch quiet pushKey={result.pushKey} off="Want to hear the moment it’s back? Get a notification on this device." />}
      </div>
    );
  return (
    <div className="sm:max-w-sm">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setResult(await notifyWhenBack(variantId, slug).catch(offline)))}
        className="flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-burgundy-600 text-base font-semibold text-white transition-[transform,background-color] hover:bg-burgundy-700 active:scale-[0.99] disabled:opacity-60"
      >
        <Icon name="bell" className="size-5" />
        {pending ? "Saving…" : "Notify me when it’s back"}
      </button>
      {result && !result.ok && (
        <p role="alert" className="mt-2 text-sm text-danger-600">
          {result.error}
        </p>
      )}
    </div>
  );
}

/** Product page: one clear primary action; once added, a stepper and a path to the cart. */
function AddToCart({ p, v }: { p: ShopProduct; v: ShopProduct["variants"][number] }) {
  const qty = qtyOf(useCart(), v.id);
  if (!v.inStock) return null;
  if (!qty)
    return (
      <button
        onClick={() => {
          cart.setQty({ variantId: v.id, name: p.name, brand: p.brand.name, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, image: p.image, slug: p.slug }, 1);
          flyToCart(document.querySelector("[data-gallery] img"));
        }}
        className="flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-burgundy-600 text-base font-semibold text-white transition-[transform,background-color] hover:bg-burgundy-700 active:scale-[0.99] motion-reduce:active:scale-100 sm:max-w-sm"
      >
        Add to cart · {rupees(v.pricePaise)}
      </button>
    );
  return (
    <div className="flex animate-[pop_260ms_cubic-bezier(.3,1.5,.5,1)] items-center gap-3">
      <Stepper product={p} variant={v} />
      <Link href="/cart" className="inline-flex h-11 items-center rounded-xl px-4 font-semibold text-burgundy-700 ring-1 ring-burgundy-600/30 hover:bg-burgundy-50">
        View cart
      </Link>
    </div>
  );
}
