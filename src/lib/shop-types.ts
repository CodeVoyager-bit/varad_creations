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
  category: { name: string; slug: string };
  image?: string;
  bestseller: boolean;
  featured: boolean;
  tags: string[];
  variants: ShopVariant[];
  /** approved verified-buyer ratings only */
  rating?: { avg: number; count: number };
}

export interface ShopProductDetail extends ShopProduct {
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

export interface ShopCategory {
  id: string;
  slug: string;
  name: string;
  description?: string;
  image?: string;
  /** up to three pack shots from its products (different brands first), used when no image is uploaded */
  packImages?: string[];
  productCount?: number;
  seo?: { title?: string; description?: string };
}
export type ShopBrand = ShopCategory & { logo?: string };

export const inStock = (p: ShopProduct) => p.variants.some((v) => v.inStock);
export const fromPrice = (p: ShopProduct) => Math.min(...p.variants.map((v) => v.pricePaise));

export interface ShopReview {
  name: string;
  rating: number;
  text?: string;
  createdAt: string;
}
