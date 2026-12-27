"use client";
import { useMemo, useState } from "react";
import { inStock, shownPrice, type ShopProduct } from "@/lib/shop-types";
import { ProductGrid } from "./catalog";
import { cx, EmptyState, Select } from "./ui";

export const SORTS = [
  ["relevance", "Sort: Recommended"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["name", "Name A–Z"],
] as const;
export type Sort = (typeof SORTS)[number][0];
type Facet = "brand" | "category";

const by: Record<Sort, (a: ShopProduct, b: ShopProduct) => number> = {
  relevance: (a, b) => Number(b.bestseller) - Number(a.bestseller) || Number(b.featured) - Number(a.featured),
  price_asc: (a, b) => shownPrice(a) - shownPrice(b),
  price_desc: (a, b) => shownPrice(b) - shownPrice(a),
  name: (a, b) => a.name.localeCompare(b.name),
};

/** Filtered and sorted; what is in stock comes first, without hiding the rest. */
export const arrange = (products: ShopProduct[], { sort, onlyInStock, facet, picked }: { sort: Sort; onlyInStock: boolean; facet?: Facet; picked: string[] }) =>
  products
    .filter((p) => (!onlyInStock || inStock(p)) && (!facet || !picked.length || picked.includes(p[facet].slug)))
    .sort(by[sort])
    .sort((a, b) => Number(inStock(b)) - Number(inStock(a)));

const facetsOf = (products: ShopProduct[], facet: Facet) => [...new Map(products.map((p) => [p[facet].slug, p[facet].name]))].sort((a, b) => a[1].localeCompare(b[1]));
export const brandsOf = (products: ShopProduct[]) => facetsOf(products, "brand");

/** Client-side filters over an already-rendered list: filtered URLs stay out of the index. */
export function ProductBrowser({ products, facet }: { products: ShopProduct[]; facet?: Facet }) {
  const [sort, setSort] = useState<Sort>("relevance");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const options = useMemo(() => (facet ? facetsOf(products, facet) : []), [products, facet]);
  const list = useMemo(() => arrange(products, { sort, onlyInStock, facet, picked }), [products, onlyInStock, picked, sort, facet]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {options.length > 1 && (
          <div className="scrollbar-none -mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:w-auto md:flex-wrap md:px-0" role="group" aria-label={`Filter by ${facet}`}>
            {options.map(([slug, name]) => {
              const on = picked.includes(slug);
              return (
                <button
                  key={slug}
                  aria-pressed={on}
                  onClick={() => setPicked(on ? picked.filter((x) => x !== slug) : [...picked, slug])}
                  className={cx("h-9 shrink-0 rounded-full border px-3 text-sm font-semibold", on ? "border-burgundy-600 bg-burgundy-600 text-white" : "border-cream-300 bg-white text-ink-700")}
                >
                  {name}
                </button>
              );
            })}
          </div>
        )}
        <label className="flex h-9 items-center gap-2 rounded-full border border-cream-300 bg-white px-3 text-sm font-semibold text-ink-700">
          <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} className="accent-burgundy-600" />
          In stock only
        </label>
        <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort products" className="ml-auto !h-9 !w-auto rounded-full text-sm">
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <p className="mb-3 text-sm text-ink-500" aria-live="polite">
        {list.length} product{list.length === 1 ? "" : "s"}
      </p>
      {list.length ? <ProductGrid products={list} /> : <EmptyState title="Nothing matches these filters" body="Try removing a filter." />}
    </div>
  );
}
