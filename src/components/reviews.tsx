"use client";
import Image from "next/image";
import { useState, useTransition } from "react";
import { rateProduct } from "@/app/actions/customer";
import { useDraft } from "@/lib/draft";
import type { ShopProduct, ShopReview } from "@/lib/shop-types";
import { PackArt } from "./product-card";
import { Button, cx, fmtDate, Icon, offline } from "./ui";

export function Stars({ value, className = "size-4" }: { value: number; className?: string }) {
  const full = Math.round(value);
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" className={cx(className, n <= full ? "fill-saffron-400 text-saffron-500" : "fill-cream-200 text-cream-300")} />
      ))}
    </span>
  );
}

/** Compact "★ 4.6 (12)" for product cards. */
export function RatingBadge({ rating }: { rating: NonNullable<ShopProduct["rating"]> }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-ink-700" aria-label={`Rated ${rating.avg} out of 5 by ${rating.count} customer${rating.count === 1 ? "" : "s"}`}>
      <Icon name="star" className="size-3.5 fill-saffron-400 text-saffron-500" />
      {rating.avg.toFixed(1)} <span className="font-normal text-ink-500">({rating.count})</span>
    </span>
  );
}

export function ReviewSection({ reviews, rating }: { reviews: ShopReview[]; rating?: ShopProduct["rating"] }) {
  return (
    <section id="reviews" className="scroll-mt-32 rounded-2xl bg-white p-4 shadow-[var(--shadow-card)] md:p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">Ratings &amp; reviews</h2>
      {rating ? (
        <p className="mt-1 flex items-center gap-2 text-sm text-ink-700">
          <Stars value={rating.avg} /> <b>{rating.avg.toFixed(1)}</b> out of 5 · {rating.count} rating{rating.count === 1 ? "" : "s"}
        </p>
      ) : (
        <p className="mt-1 text-sm text-ink-500">No reviews yet. Customers can rate this from their order once it’s delivered.</p>
      )}
      {reviews.length > 0 && (
        <ul className="mt-3 divide-y divide-cream-200">
          {reviews.map((r, i) => (
            <li key={i} className="py-3">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <Stars value={r.rating} className="size-3.5" />
                <b className="text-ink-900">{r.name}</b>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-leaf-700">
                  <Icon name="check" className="size-3.5" /> Verified buyer
                </span>
                <span className="text-xs text-ink-500">{fmtDate(r.createdAt, false)}</span>
              </p>
              {r.text && <p className="mt-1 text-sm text-ink-700">{r.text}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-ink-500">Only customers whose order was delivered can review, and the shop checks each review before it appears.</p>
    </section>
  );
}

type Item = { productId: string; name: string; brand: string; image?: string };
type Mine = { rating: number; text?: string; status: "pending" | "approved" | "rejected" };

/** Delivered order: rate each product (stars, optional words). */
export function RateItems({ orderId, items, mine }: { orderId: string; items: Item[]; mine: Record<string, Mine> }) {
  return (
    <ul className="divide-y divide-cream-200">
      {items.map((it) => (
        <RateOne key={it.productId} orderId={orderId} item={it} mine={mine[it.productId]} />
      ))}
    </ul>
  );
}

const STATUS = { pending: "Waiting for the shop to check", approved: "Published", rejected: "Not published" };

function RateOne({ orderId, item, mine }: { orderId: string; item: Item; mine?: Mine }) {
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [text, setText] = useState(mine?.text ?? "");
  const [saved, setSaved] = useState<Mine | undefined>(mine);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(!mine);
  useDraft(
    `review:${orderId}:${item.productId}`,
    { rating, text },
    (d) => {
      setRating(d.rating);
      setText(d.text);
      setEditing(true);
    },
    { rating: saved?.rating ?? 0, text: saved?.text ?? "" },
  );
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-[var(--color-tile)]">
          {item.image ? <Image src={item.image} alt="" fill sizes="48px" className="object-contain p-1 mix-blend-multiply" /> : <PackArt name={item.name} brand={item.brand} className="size-full" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{item.name}</p>
          {saved && !editing ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
              <Stars value={saved.rating} className="size-3.5" /> {STATUS[saved.status]}
              <button type="button" onClick={() => setEditing(true)} className="font-semibold text-burgundy-700 underline">
                Edit
              </button>
            </p>
          ) : (
            <fieldset className="flex gap-0.5">
              <legend className="sr-only">Your rating for {item.name}</legend>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="cursor-pointer p-0.5">
                  <input type="radio" name={`rate-${item.productId}`} value={n} checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" />
                  <Icon name="star" className={cx("size-7 rounded transition-transform peer-focus-visible:ring-2 peer-focus-visible:ring-saffron-500 active:scale-90", n <= rating ? "fill-saffron-400 text-saffron-500" : "fill-white text-ink-300")} />
                  <span className="sr-only">
                    {n} star{n > 1 ? "s" : ""}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
      </div>
      {editing && rating > 0 && (
        <form
          className="mt-2 space-y-2 pl-15"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            start(async () => {
              const r = await rateProduct({ orderId, productId: item.productId, rating, text }).catch(offline);
              if (!r.ok) return setError(r.error);
              setSaved({ rating, text, status: "pending" });
              setEditing(false);
            });
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="What did you like? (optional)"
            aria-label={`Review of ${item.name} (optional)`}
            className="w-full rounded-xl border border-cream-300 bg-white px-3 py-2 text-base outline-none focus:border-burgundy-500 sm:text-sm"
          />
          <div className="flex items-center gap-3">
            <Button size="sm" disabled={pending}>
              {pending ? "Sending…" : saved ? "Update review" : "Submit review"}
            </Button>
            {error && (
              <p role="alert" className="text-sm text-danger-600">
                {error}
              </p>
            )}
          </div>
        </form>
      )}
    </li>
  );
}
