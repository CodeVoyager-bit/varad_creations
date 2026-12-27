import type { FoodInfo, NonFoodInfo, ProductVideo } from "./types";

/** Public, serializable catalog shapes (no internal stock numbers beyond what's shown). */
export interface ShopVariant {
  id: string;
  label: string;
  mrpPaise: number;
  pricePaise: number;
  inStock: boolean;
  /** set only when stock is at or below the low-stock threshold (real numbers, no fake urgency) */
  fewLeft?: number;
  /** unit sale price (Legal Metrology), e.g. "₹34.00 / 100 g" */
  unitPrice?: string;
  /** lowest selling price in the last 30 days, shown next to any discount */
  lowest30Paise?: number;
}

export interface ShopProduct {
  id: string;
  slug: string;
  name: string;
  brand: { name: string; slug: string };
  /** its main one */
  category: { name: string; slug: string };
  /** on a category page: its shelves there (lib/subcategories.ts) */
  subs?: string[];
  image?: string;
  bestseller: boolean;
  featured: boolean;
  tags: string[];
  variants: ShopVariant[];
  /** approved verified-buyer ratings only */
  rating?: { avg: number; count: number };
}

export interface ShopProductDetail extends ShopProduct {
  /** everywhere it is shown, the main place first */
  places: { category: { name: string; slug: string }; sub: { name: string; slug: string } }[];
  kind: "food" | "nonfood";
  description: string;
  images: string[];
  labelImages: string[];
  videos: ProductVideo[];
  status: "active" | "discontinued";
  food?: FoodInfo;
  nonFood?: NonFoodInfo;
  attributes: { label: string; value: string }[];
  seo?: { title?: string; description?: string };
  updatedAt: string;
}

export const isIn = (p: Pick<ShopProductDetail, "places">, category: string) => p.places.some((a) => a.category.slug === category);

export interface ShopSub {
  slug: string;
  name: string;
  count: number;
  packImage?: string;
}

export interface ShopCategory {
  id: string;
  slug: string;
  name: string;
  description?: string;
  image?: string;
  /** its best-ranked product's photo (bestsellers first), used when no image is uploaded */
  packImage?: string;
  productCount?: number;
  subs?: ShopSub[];
  seo?: { title?: string; description?: string };
}
export type ShopBrand = ShopCategory & { logo?: string };

export const inStock = (p: ShopProduct) => p.variants.some((v) => v.inStock);
/** Sold-out products go to the end; otherwise the order stays. */
export const inStockFirst = (products: ShopProduct[]) => [...products].sort((a, b) => Number(inStock(b)) - Number(inStock(a)));
/** Rows in order of importance, each without what the rows before it show, unless that would leave it nearly empty. */
export function withoutRepeats(rows: ShopProduct[][], enough = 4): ShopProduct[][] {
  const shown = new Set<string>();
  return rows.map((row) => {
    const left = row.filter((p) => !shown.has(p.id));
    const kept = left.length < enough ? row : left;
    kept.forEach((p) => shown.add(p.id));
    return kept;
  });
}
/** The pack a card shows and a product page opens with: the first one that can be bought. */
export const shownPack = (p: ShopProduct) => p.variants.find((v) => v.inStock) ?? p.variants[0];
/** Its price, so lists sorted by price read in order. */
export const shownPrice = (p: ShopProduct) => shownPack(p).pricePaise;

export interface ShopReview {
  name: string;
  rating: number;
  text?: string;
  createdAt: string;
}

/**
 * One row for a returning customer: what they looked at, then what they bought, then others (their categories
 * first) until it is full at every width: 4 or 6 across. Nothing twice; bestsellers have their own row below.
 */
export function pickedFor(viewed: string[], bought: string[], products: ShopProduct[], fill = 8): ShopProduct[] {
  const known = [...new Set([...viewed, ...bought])].map((id) => products.find((p) => p.id === id)).filter((p): p is ShopProduct => !!p);
  if (!known.length) return [];
  const liked = new Set(known.map((p) => p.category.slug));
  const rank = (p: ShopProduct) => (liked.has(p.category.slug) ? 2 : 0) + Number(p.featured);
  const more = products.filter((p) => !p.bestseller && inStock(p) && !known.includes(p)).sort((a, b) => rank(b) - rank(a));
  return inStockFirst([...known, ...more.slice(0, Math.max(0, fill - known.filter(inStock).length))]);
}
