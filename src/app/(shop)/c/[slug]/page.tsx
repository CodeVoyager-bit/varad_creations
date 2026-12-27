import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { JsonLd, PageMotion } from "@/components/catalog";
import { Shelves } from "@/components/shelves";
import { isIn } from "@/lib/shop-types";
import { siteUrl } from "@/lib/site";
import { getCatalog, getRedirect, getSettings, toCard } from "@/server/storefront";

// fully static so unknown slugs get a real 404 (or 308 to a renamed category)
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  const { categories } = await getCatalog();
  return categories.length ? categories.map((c) => ({ slug: c.slug })) : [{ slug: "_" }];
}

async function load(slug: string) {
  const { categories, products } = await getCatalog();
  const cat = categories.find((c) => c.slug === slug);
  if (!cat) {
    const to = await getRedirect(`/c/${slug}`);
    if (to) permanentRedirect(to);
    notFound();
  }
  return { cat, categories: categories.filter((c) => c.productCount || c === cat), products: products.filter((p) => isIn(p, slug) && p.status === "active").map((p) => ({ ...toCard(p), subs: p.places.filter((a) => a.category.slug === slug).map((a) => a.sub.slug) })) };
}

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const [{ cat }, { delivery }] = await Promise.all([load((await params).slug), getSettings()]);
  return {
    title: cat.seo?.title ?? `${cat.name} — buy online in Pune & PCMC`,
    description: cat.seo?.description ?? cat.description ?? `Branded ${cat.name.toLowerCase()} delivered across Pune and PCMC within ${delivery.windowHours} hours of order confirmation.`,
    alternates: { canonical: `/c/${cat.slug}` },
  };
}

export default async function CategoryPage({ params }: PageProps<"/c/[slug]">) {
  const { cat, categories, products } = await load((await params).slug);
  return (
    <PageMotion>
      <div>
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
              { "@type": "ListItem", position: 2, name: "Categories", item: `${siteUrl}/categories` },
              { "@type": "ListItem", position: 3, name: cat.name, item: `${siteUrl}/c/${cat.slug}` },
            ],
          }}
        />
        <Shelves categories={categories} active={cat} products={products} />
      </div>
    </PageMotion>
  );
}
