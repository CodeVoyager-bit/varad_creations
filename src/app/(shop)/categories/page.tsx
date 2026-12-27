import type { Metadata } from "next";
import { PageMotion } from "@/components/catalog";
import { Shelves } from "@/components/shelves";
import { getCatalog, toCard } from "@/server/storefront";

export const metadata: Metadata = { title: "Categories", description: "Shop namkeen, bakery, pickles, fasting snacks and more by category.", alternates: { canonical: "/categories" } };

export default async function CategoriesPage() {
  const { categories, products } = await getCatalog();
  return (
    <PageMotion>
      <Shelves categories={categories.filter((c) => c.productCount)} products={products.filter((p) => p.status === "active").map(toCard)} />
    </PageMotion>
  );
}
