"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type MouseEvent, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { rupees } from "@/lib/money";
import { shownPrice, type ShopCategory, type ShopProduct } from "@/lib/shop-types";
import { CategoryArt, ProductGrid } from "./catalog";
import { arrange, brandsOf, SORTS, type Sort } from "./product-browser";
import { cx, EmptyState, Icon, Select } from "./ui";

type Props = { categories: ShopCategory[]; active?: ShopCategory; products: ShopProduct[] };

const subHref = (category: string, sub: string) => `/c/${category}?sub=${encodeURIComponent(sub)}`;

/** Only the row or rail itself scrolls, never the page. */
function centre(box: HTMLElement | null) {
  const on = box?.querySelector<HTMLElement>("[aria-current]");
  if (!box || !on) return;
  const [a, b] = [on.getBoundingClientRect(), box.getBoundingClientRect()];
  box.scrollLeft += a.left - b.left - (box.clientWidth - a.width) / 2;
  box.scrollTop += a.top - b.top - (box.clientHeight - a.height) / 2;
}

function RailLink({ href, on, art, children, onClick }: { href: string; on: boolean; art: ReactNode; children: ReactNode; onClick?: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <li>
      <Link
        href={href}
        onClick={onClick}
        aria-current={on ? "page" : undefined}
        className={cx(
          "group relative flex flex-col items-center gap-1 px-1.5 py-2 text-center text-[11px] leading-tight before:absolute before:inset-y-2 before:left-0 before:rounded-r before:border-l-[3px] before:content-[''] md:flex-row md:gap-3 md:rounded-xl md:px-3 md:py-1.5 md:text-left md:text-sm",
          on ? "font-bold text-burgundy-700 before:border-burgundy-600 md:bg-burgundy-50" : "font-medium text-ink-700 before:border-transparent md:hover:bg-cream-100",
        )}
      >
        <span className={cx("relative grid size-13 shrink-0 place-items-center overflow-hidden rounded-2xl transition-transform group-active:scale-95 md:size-10 md:rounded-xl", on ? "bg-saffron-100" : "bg-[var(--color-tile)]")}>{art}</span>
        <span className="[overflow-wrap:anywhere]">{children}</span>
      </Link>
    </li>
  );
}

/**
 * The shop by shelves: every category across the top, the open one's subcategories down the left, its
 * products beside them. Another subcategory is shown at once from the list already on the page.
 */
function View({ categories, active, products, sub: want }: Props & { sub: string | null }) {
  const tabs = useRef<HTMLUListElement>(null);
  const rail = useRef<HTMLUListElement>(null);
  const [filtering, setFiltering] = useState(false);
  const [sort, setSort] = useState<Sort>("relevance");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const shelves = active?.subs ?? [];
  const sub = shelves.find((s) => s.slug === want);
  const here = sub ? products.filter((p) => p.subs?.includes(sub.slug)) : products;
  const brands = brandsOf(here);
  const brandsOn = picked.filter((b) => brands.some(([slug]) => slug === b)); // one chosen on another shelf may not be here
  const list = arrange(here, { sort, onlyInStock, facet: "brand", picked: brandsOn });
  const filters = Number(sort !== "relevance") + Number(onlyInStock) + brandsOn.length;
  const prices = list.map(shownPrice);
  const range = prices.length ? [...new Set([Math.min(...prices), Math.max(...prices)])].map((p) => rupees(p)).join("–") : "";

  useEffect(() => centre(tabs.current), [active?.slug]);
  useEffect(() => centre(rail.current), [active?.slug, sub?.slug]);

  /** Within the category nothing has to be fetched: the address changes, so Back and a shared link still work. */
  const show = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (href !== location.pathname + location.search) window.history.pushState(null, "", href);
    window.scrollTo({ top: 0 });
  };
  const base = active && `/c/${active.slug}`;
  const nextSub = active && shelves[sub ? shelves.indexOf(sub) + 1 : shelves.length];
  const nextCat = active && categories[categories.findIndex((c) => c.slug === active.slug) + 1];
  const next = nextSub ? { name: nextSub.name, href: subHref(active.slug, nextSub.slug), onClick: show(subHref(active.slug, nextSub.slug)) } : nextCat && { name: nextCat.name, href: `/c/${nextCat.slug}` };

  return (
    <div className="mx-auto max-w-6xl pt-3 md:px-4 md:pt-5">
      <nav aria-label="Categories">
        <ul ref={tabs} className="scrollbar-none flex gap-2 overflow-x-auto px-3 pb-3 md:px-0 md:pb-5">
          {[undefined, ...categories].map((c) => {
            const on = c?.slug === active?.slug;
            return (
              <li key={c?.slug ?? "all"} className="shrink-0">
                <Link
                  href={c ? `/c/${c.slug}` : "/categories"}
                  aria-current={on ? "true" : undefined}
                  className={cx("flex h-11 items-center gap-2 rounded-full border pr-4 text-sm font-semibold whitespace-nowrap transition-colors", c ? "pl-1.5" : "pl-4", on ? "border-burgundy-600 bg-burgundy-600 text-white" : "border-cream-300 bg-white text-ink-900 hover:border-burgundy-600")}
                >
                  {c && (
                    <span className="relative size-8 shrink-0 overflow-hidden rounded-full bg-[var(--color-tile)] [&_img]:p-0.5 [&_svg]:p-1.5">
                      <CategoryArt c={c} />
                    </span>
                  )}
                  {c?.name ?? "All"}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-x-2.5 pr-2.5 md:grid-cols-[13.5rem_minmax(0,1fr)] md:gap-x-6 md:pr-0">
        <nav aria-label={active ? `${active.name} subcategories` : "Subcategories"} className="sticky top-[calc(8rem+var(--safe-top))] md:top-24">
          <ul
            ref={rail}
            className="scrollbar-none max-h-[calc(100dvh-15.75rem-var(--safe-top)-var(--safe-bottom))] overflow-y-auto rounded-r-2xl bg-white py-1 shadow-[var(--shadow-card)] md:max-h-[calc(100dvh-11rem)] md:rounded-2xl md:p-2 max-md:[body:has([data-cart-bar])_&]:max-h-[calc(100dvh-20rem-var(--safe-top)-var(--safe-bottom))]"
          >
            {active ? (
              <>
                <RailLink href={base!} on={!sub} onClick={show(base!)} art={<Icon name="grid" className="size-6 text-burgundy-600" />}>
                  All
                </RailLink>
                {shelves.map((s) => {
                  const href = subHref(active.slug, s.slug);
                  return (
                    <RailLink key={s.slug} href={href} on={s === sub} onClick={show(href)} art={<CategoryArt c={s} />}>
                      {s.name}
                    </RailLink>
                  );
                })}
              </>
            ) : (
              categories.map((c) => (
                <li key={c.slug} className="border-cream-200 not-first:mt-1 not-first:border-t not-first:pt-2">
                  <p id={`in-${c.slug}`} className="px-1 text-center text-[11px] leading-tight font-bold text-ink-500 [overflow-wrap:anywhere] md:px-3 md:text-left md:text-xs">
                    {c.name}
                  </p>
                  <ul aria-labelledby={`in-${c.slug}`}>
                    {(c.subs?.length ? c.subs : [undefined]).map((s) => (
                      <RailLink key={s?.slug ?? "all"} href={s ? subHref(c.slug, s.slug) : `/c/${c.slug}`} on={false} art={<CategoryArt c={s ?? c} />}>
                        {s?.name ?? "All"}
                      </RailLink>
                    ))}
                  </ul>
                </li>
              ))
            )}
          </ul>
        </nav>

        <section className="min-w-0" aria-labelledby="shelf">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 id="shelf" className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink-900 md:text-[1.75rem]">
                {sub?.name ?? active?.name ?? "All products"}
              </h1>
              <p className="mt-0.5 text-xs text-ink-500 md:text-sm" aria-live="polite">
                {list.length} product{list.length === 1 ? "" : "s"}
                {range && <span className="whitespace-nowrap"> · {range}</span>}
              </p>
            </div>
            {here.length > 1 && (
              <button
                type="button"
                aria-expanded={filtering}
                aria-controls="shelf-filters"
                onClick={() => setFiltering(!filtering)}
                className={cx("flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold", filters ? "border-burgundy-600 bg-burgundy-50 text-burgundy-700" : "border-cream-300 bg-white text-ink-900")}
              >
                <Icon name="filter" className="size-4" /> Filter{filters > 0 && ` (${filters})`}
              </button>
            )}
          </div>
          {active?.description && !sub && <p className="mt-1 hidden max-w-2xl text-sm text-ink-500 md:block">{active.description}</p>}

          <div id="shelf-filters" hidden={!filtering} className="mt-2 space-y-3 rounded-2xl bg-white p-3 shadow-[var(--shadow-card)]">
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort products">
              {SORTS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-ink-700">
              <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} className="size-5 accent-burgundy-600" /> In stock only
            </label>
            {brands.length > 1 && (
              <div role="group" aria-label="Brand" className="flex flex-wrap gap-2">
                {brands.map(([slug, name]) => {
                  const on = brandsOn.includes(slug);
                  return (
                    <button
                      key={slug}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPicked(on ? picked.filter((x) => x !== slug) : [...picked, slug])}
                      className={cx("min-h-11 max-w-full cursor-pointer rounded-full border px-3.5 text-sm font-semibold", on ? "border-burgundy-600 bg-burgundy-600 text-white" : "border-cream-300 bg-white text-ink-700")}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            )}
            {filters > 0 && (
              <button
                type="button"
                className="min-h-11 cursor-pointer text-sm font-semibold text-burgundy-700 underline"
                onClick={() => {
                  setSort("relevance");
                  setOnlyInStock(false);
                  setPicked([]);
                }}
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="mt-3">
            {list.length ? (
              <ProductGrid products={list} className="grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3 md:gap-x-3 md:gap-y-4 lg:grid-cols-4" />
            ) : here.length ? (
              <EmptyState title="Nothing matches these filters" body="Try removing a filter." />
            ) : (
              <EmptyState title="Nothing here right now" body="Please look in another category." />
            )}
          </div>
          {next && (
            <Link href={next.href} onClick={"onClick" in next ? next.onClick : undefined} className="mx-auto mt-6 flex min-h-12 w-fit wrap-anywhere items-center gap-1 rounded-full border border-burgundy-600/30 bg-white px-5 text-center text-sm font-semibold text-burgundy-700 hover:bg-burgundy-50">
              Next: {next.name} <Icon name="chevron" className="size-4 shrink-0" />
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}

function FromAddress(p: Props) {
  return <View {...p} sub={useSearchParams().get("sub")} />;
}

/** The page is the same file for everyone, with the whole category in it; ?sub= is read in the browser. */
export function Shelves(p: Props) {
  return (
    <Suspense fallback={<View {...p} sub={null} />}>
      <FromAddress {...p} />
    </Suspense>
  );
}
