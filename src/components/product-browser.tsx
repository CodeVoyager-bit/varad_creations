"use client";
import { useId, useState } from "react";
import { inStock, inStockFirst, shownPrice, type ShopProduct } from "@/lib/shop-types";
import { ProductGrid } from "./catalog";
import { cx, EmptyState, Icon, Select } from "./ui";

const SORTS = [
  ["relevance", "Sort: Recommended"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["name", "Name A–Z"],
] as const;
type Sort = (typeof SORTS)[number][0];
type Facet = "brand" | "category";

const by: Record<Sort, (a: ShopProduct, b: ShopProduct) => number> = {
  relevance: (a, b) => Number(b.bestseller) - Number(a.bestseller) || Number(b.featured) - Number(a.featured),
  price_asc: (a, b) => shownPrice(a) - shownPrice(b),
  price_desc: (a, b) => shownPrice(b) - shownPrice(a),
  name: (a, b) => a.name.localeCompare(b.name),
};

/** Filtered and sorted; what is in stock comes first, without hiding the rest. */
const arrange = (products: ShopProduct[], { sort, onlyInStock, facet, picked }: { sort: Sort; onlyInStock: boolean; facet?: Facet; picked: string[] }) =>
  inStockFirst(products.filter((p) => (!onlyInStock || inStock(p)) && (!facet || !picked.length || picked.includes(p[facet].slug))).sort(by[sort]));

const facetsOf = (products: ShopProduct[], facet: Facet) => [...new Map(products.map((p) => [p[facet].slug, p[facet].name]))].sort((a, b) => a[1].localeCompare(b[1]));

/** Sorting and filters over a list that is already on the page (filtered pages stay out of the index): what is left, the Filter button, the panel it opens, and the "In stock only" tick box when it stands outside the panel. */
export function useFilters(products: ShopProduct[], facet: Facet, stockOutside = false) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<Sort>("relevance");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const options = facetsOf(products, facet);
  const picked = chosen.filter((x) => options.some(([slug]) => slug === x)); // one chosen on another shelf may not be here
  const on = Number(sort !== "relevance") + Number(onlyInStock && !stockOutside) + picked.length;

  const stock = (
    <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-900">
      <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} className="size-5 cursor-pointer accent-burgundy-600" /> In stock only
    </label>
  );
  const button = products.length > 1 && (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={id}
      onClick={() => setOpen(!open)}
      className={cx("flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold", on ? "border-burgundy-600 bg-burgundy-50 text-burgundy-700" : "border-cream-300 bg-white text-ink-900")}
    >
      <Icon name="filter" className="size-4" /> Filter{on > 0 && ` (${on})`}
    </button>
  );
  const panel = (
    <div id={id} hidden={!open} className="mt-2 space-y-3 rounded-2xl bg-white p-3 shadow-[var(--shadow-card)]">
      <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort products">
        {SORTS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      {!stockOutside && stock}
      {options.length > 1 && (
        <div role="group" aria-label={facet === "brand" ? "Brand" : "Category"} className="flex flex-wrap gap-2">
          {options.map(([slug, name]) => {
            const is = picked.includes(slug);
            return (
              <button
                key={slug}
                type="button"
                aria-pressed={is}
                onClick={() => setChosen(is ? chosen.filter((x) => x !== slug) : [...chosen, slug])}
                className={cx("min-h-11 max-w-full cursor-pointer rounded-full border px-3.5 text-sm font-semibold", is ? "border-burgundy-600 bg-burgundy-600 text-white" : "border-cream-300 bg-white text-ink-700")}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}
      {on > 0 && (
        <button
          type="button"
          className="min-h-11 cursor-pointer text-sm font-semibold text-burgundy-700 underline"
          onClick={() => {
            setSort("relevance");
            if (!stockOutside) setOnlyInStock(false);
            setChosen([]);
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
  return { list: arrange(products, { sort, onlyInStock, facet, picked }), stock, button, panel };
}

export function ProductBrowser({ products, facet }: { products: ShopProduct[]; facet: Facet }) {
  const { list, stock, button, panel } = useFilters(products, facet, true);
  return (
    <div>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-ink-500" aria-live="polite">
          {list.length} product{list.length === 1 ? "" : "s"}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          {products.length > 1 && stock}
          {button}
        </div>
      </div>
      {panel}
      <div className="mt-3">{list.length ? <ProductGrid products={list} /> : <EmptyState title="Nothing matches these filters" body="Try removing a filter." />}</div>
    </div>
  );
}
