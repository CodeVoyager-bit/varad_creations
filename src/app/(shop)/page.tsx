import Image from "next/image";
import Link from "next/link";
import { BrandCards, CategoryTiles, JsonLd, PageMotion, ProductRow, SectionHeader } from "@/components/catalog";
import { LocationPill } from "@/components/shop-chrome";
import { InstallApp, PickedRow } from "@/components/shopper-extras";
import { cx, Icon } from "@/components/ui";
import { rupees } from "@/lib/money";
import { withoutRepeats } from "@/lib/shop-types";
import { siteUrl } from "@/lib/site";
import { getCatalog, getOffers, getSettings, getStorefront, toCard } from "@/server/storefront";

export const metadata = { alternates: { canonical: "/" } };

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default async function HomePage() {
  const [s, { categories, brands, products }, front, offers] = await Promise.all([getSettings(), getCatalog(), getStorefront(), getOffers()]);
  const live = products.filter((p) => p.status === "active");
  const cards = live.map(toCard);
  const banner = front.banners.find((b) => b.active);
  const a = s.address;
  const ranked = [...live].sort((x, y) => Number(y.bestseller) - Number(x.bestseller) || Number(y.featured) - Number(x.featured));
  const packsOf = (slug?: string) => ranked.filter((p) => p.image && (!slug || p.category.slug === slug)).map((p) => p.image!);
  // shelves with enough products to fill a row, largest first
  const own = (c: { slug: string }) => cards.filter((p) => p.category.slug === c.slug);
  const shelves = categories.filter((c) => own(c).length >= 4).sort((x, y) => own(y).length - own(x).length);
  const hero = shelves[0];
  const promos = shelves.slice(1, 3).map((c) => ({
    href: `/c/${c.slug}`,
    title: `${c.name} favourites`,
    sub: c.description ?? `${count(own(c).length, "pick")} from ${count(new Set(own(c).map((p) => p.brand.slug)).size, "brand")}`,
    packs: packsOf(c.slug),
  }));
  // the "upvas" collection is the coloured block, not a row
  const collections = front.collections.filter((c) => c.active);
  const rowsOf = collections.filter((c) => c.tag !== "upvas");
  const upvas = collections.length > rowsOf.length && categories.find((c) => c.slug === "fasting" && c.productCount);
  // what is picked in Admin comes first; a category's shelf shows what is left of it
  const [bestsellers, ...rest] = withoutRepeats([cards.filter((p) => p.bestseller), ...rowsOf.map((c) => cards.filter((p) => p.tags.includes(c.tag))), cards.filter((p) => p.featured), ...shelves.map(own)]);
  const handpicked = rest[rowsOf.length];
  // each product sits on exactly one shelf here, its main category's, so shelves can carry the photo morph
  const shelfRows = shelves.map((c, i) => <ProductRow key={c.id} morph title={c.name} href={`/c/${c.slug}`} products={rest[rowsOf.length + 1 + i]} />);

  return (
    <PageMotion>
      <JsonLd
        data={[
          { "@context": "https://schema.org", "@type": "WebSite", name: s.businessName, url: siteUrl },
          {
            "@context": "https://schema.org",
            "@type": "Store",
            name: s.businessName,
            url: siteUrl,
            telephone: s.phone.replace(/\s/g, ""),
            address: { "@type": "PostalAddress", streetAddress: a.line1, addressLocality: a.city, addressRegion: a.state, postalCode: a.pincode, addressCountry: "IN" },
            areaServed: [{ "@type": "City", name: "Pune" }, { "@type": "City", name: "Pimpri-Chinchwad" }],
            ...(s.instagram ? { sameAs: [s.instagram] } : {}),
            logo: new URL(s.logoUrl ?? "/brand/varad-round.png", siteUrl).href,
          },
        ]}
      />
      {front.announcement && <p className="bg-saffron-100 px-4 py-2 text-center text-sm font-medium text-saffron-700">{front.announcement}</p>}

      <section aria-label="Highlights" className="mx-auto max-w-7xl pt-3 md:px-4 md:pt-5">
        <ul className="scrollbar-none flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 md:px-0 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)] lg:overflow-visible">
          <li className="rise w-[92%] shrink-0 snap-start md:w-[60%] lg:w-auto">
            <Hero
              href={banner?.href ?? (hero ? `/c/${hero.slug}` : "/products")}
              title={banner?.title ?? "Indori favourites, delivered home."}
              sub={banner?.subtitle ?? `Sealed packs from Indore's favourite makers, delivered across ${s.service.areasLabel}.`}
              image={banner?.image}
            />
          </li>
          {promos.map((p, i) => (
            <li key={p.href} className="rise w-[88%] shrink-0 snap-start md:w-[45%] lg:w-auto" style={{ "--i": i + 1 } as React.CSSProperties}>
              <Promo {...p} cta="Explore" tone={["bg-[#ddd1fa]", "bg-[#d3eac2]"][i]} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Delivery" className="mx-auto max-w-7xl px-4 pt-3">
        <div className="hidden md:block lg:hidden">
          <LocationPill areasLabel={s.service.areasLabel} windowHours={s.delivery.windowHours} />
        </div>
        <ul className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          {[
            { icon: "clock" as const, text: `Delivery within ${s.delivery.windowHours} hours` },
            { icon: "truck" as const, text: `Free delivery over ${rupees(s.delivery.freeAbovePaise)}*` },
            { icon: "wallet" as const, text: s.upiReady ? "UPI or cash on delivery" : "Cash on delivery" },
            { icon: "shield" as const, text: "Sealed, branded packs" },
          ].map((x, i) => (
            <li key={x.text} style={{ "--i": i + 3 } as React.CSSProperties} className="rise flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-medium text-ink-700 ring-1 ring-black/[0.06]">
              <Icon name={x.icon} className="size-4 text-leaf-600" />
              {x.text}
            </li>
          ))}
        </ul>
      </section>

      <InstallApp name={s.businessName} />

      <section className="reveal mx-auto max-w-7xl px-4 pt-3">
        <SectionHeader title="Shop by category" href="/categories" />
        <CategoryTiles categories={categories} />
      </section>

      <PickedRow products={cards} />

      <ProductRow title="Bestsellers" href="/products" products={bestsellers} />

      {upvas && <UpvasBlock href={`/c/${upvas.slug}`} />}

      {offers.length > 0 && (
        <section className="reveal mx-auto max-w-7xl px-4 py-4">
          <SectionHeader title="Offers for you" />
          <ul className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-3 md:px-0">
            {offers.map((o) => (
              <li key={o.code} className="group relative flex w-72 shrink-0 items-stretch rounded-2xl bg-white ring-1 ring-black/[0.06] md:w-auto">
                <span className="grid w-14 shrink-0 place-items-center rounded-l-2xl border-r-2 border-dashed border-cream-300 bg-saffron-50 text-saffron-700">
                  <Icon name="tag" className="size-5 transition-transform duration-500 group-hover:-rotate-12 group-hover:scale-110 motion-reduce:transform-none" />
                </span>
                <span aria-hidden className="absolute -top-2 left-[3.05rem] size-4 rounded-full bg-cream-100 ring-1 ring-inset ring-black/[0.06] [clip-path:inset(50%_0_0_0)]" />
                <span aria-hidden className="absolute -bottom-2 left-[3.05rem] size-4 rounded-full bg-cream-100 ring-1 ring-inset ring-black/[0.06] [clip-path:inset(0_0_50%_0)]" />
                <span className="min-w-0 p-3.5">
                  <b className="block font-mono text-[15px] tracking-wider text-ink-900">{o.code}</b>
                  <span className="mt-0.5 block text-sm leading-snug text-ink-700">{o.description}</span>
                  <span className="mt-1 block text-xs text-ink-500">Apply in your cart · one coupon per order</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shelfRows.slice(0, 2)}

      <section className="reveal mx-auto max-w-7xl px-4 py-4">
        <SectionHeader title="Shop by brand" href="/brands" />
        <BrandCards brands={brands} />
      </section>

      {rowsOf.map((c, i) => (
        <ProductRow key={c.id} title={c.title} products={rest[i]} />
      ))}

      {shelfRows.slice(2)}

      <ProductRow title="Handpicked for you" href="/products" products={handpicked} />

      <section className="reveal mx-auto max-w-7xl px-4 py-6">
        <div className="grid grid-cols-1 gap-4 rounded-3xl bg-white p-5 ring-1 ring-black/[0.06] md:grid-cols-3 md:p-6">
          {[
            { icon: "shield" as const, title: "Sealed, branded packs", body: "Packaged products from the brands you know — never loose or repacked." },
            {
              icon: "store" as const,
              title: "A real shop in Hadapsar",
              body: (
                <>
                  {a.line1}, {a.city} {a.pincode} ·{" "}
                  <a className="font-semibold text-burgundy-700 underline" href={`tel:${s.phone.replace(/\s/g, "")}`}>
                    {s.phone}
                  </a>
                </>
              ),
            },
            { icon: "wallet" as const, title: "Honest pricing", body: `No hidden fees — only a ${rupees(s.delivery.feePaise)} delivery charge below ${rupees(s.delivery.freeAbovePaise)}.` },
          ].map((x) => (
            <div key={x.title} className="flex gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-leaf-50 text-leaf-700">
                <Icon name={x.icon} className="size-5" />
              </span>
              <p className="text-sm text-ink-700">
                <b className="mb-0.5 block text-ink-900">{x.title}</b>
                {x.body}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-3 px-1 text-xs text-ink-500">*Free delivery when your order total after coupon discounts is {rupees(s.delivery.freeAbovePaise)} or more.</p>
      </section>
    </PageMotion>
  );
}

/** Packs cut out by hand (public/brand/packs): shop photos keep a white corner that shows on a strong colour. Replace the files when a pack is no longer sold. */
function Packs({ packs, preload }: { packs: { file: string; className: string }[]; preload?: boolean }) {
  return packs.map((p, i) => (
    <span key={p.file} aria-hidden className={cx("float absolute", p.className)} style={{ animationDelay: `${i * -1.3}s` }}>
      <Image src={`/brand/packs/${p.file}.webp`} alt="" fill preload={preload} sizes="(min-width:1024px) 190px, 130px" className="object-contain drop-shadow-[0_10px_12px_rgb(36_23_15/0.25)] transition-transform duration-500 ease-out group-hover:-translate-y-1.5 motion-reduce:transform-none" />
    </span>
  ));
}

const PILL = "relative z-10 mt-auto inline-flex h-10 w-fit items-center gap-1 rounded-full pl-4 pr-3 text-sm font-semibold text-white transition-transform group-active:scale-[0.97] motion-reduce:transform-none";
const Go = () => <Icon name="chevron" className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />;

function Hero({ href, title, sub, image }: { href: string; title: string; sub: string; image?: string }) {
  return (
    <Link href={href} className="group relative isolate flex h-full min-h-[15.625rem] flex-col overflow-hidden rounded-3xl bg-[#ffd25e] p-4.5 xl:min-h-[16.875rem] xl:p-7">
      {image && <Image src={image} alt="" fill preload sizes="(max-width:768px) 90vw, 560px" className="-z-10 object-cover opacity-25" />}
      <h1 className="relative z-10 max-w-[17rem] font-display text-[1.6875rem] font-extrabold leading-[1.02] tracking-[-0.025em] text-ink-900 xl:max-w-[22rem] xl:text-[2.25rem]">{title}</h1>
      <p className="mb-3 mt-2.5 line-clamp-4 hidden max-w-[12rem] text-[15px] leading-snug text-ink-700 xl:block">{sub}</p>
      <span className={cx(PILL, "bg-ink-900")}>
        Shop now <Go />
      </span>
      <Packs
        preload
        packs={[
          { file: "banana-chips", className: "bottom-14 right-28 h-28 w-[5.25rem] -rotate-12 xl:-bottom-5 xl:right-44 xl:h-36 xl:w-[6.5rem]" },
          { file: "khari", className: "-right-4 bottom-10 h-28 w-[6.5rem] rotate-[11deg] xl:bottom-14 xl:h-[9.5rem] xl:w-36" },
          { file: "aloo-bhujiya", className: "-bottom-3 right-11 h-36 w-[6.75rem] rotate-1 xl:-bottom-5 xl:right-[4.25rem] xl:h-[11.5rem] xl:w-[8.625rem]" },
        ]}
      />
    </Link>
  );
}

/** Breaks up the product rows. It leads to the Fasting category and is switched off with the "upvas" collection in Admin. */
function UpvasBlock({ href }: { href: string }) {
  return (
    <section aria-label="Upvas" className="reveal mx-auto max-w-7xl px-4 pt-4">
      <Link href={href} className="group relative isolate flex min-h-[10.75rem] flex-col overflow-hidden rounded-3xl bg-[#fbcfd6] p-4.5 text-[#3a1018] md:min-h-[12rem] md:p-7">
        <h2 className="relative z-10 max-w-[9rem] font-display text-[1.375rem] font-extrabold leading-[1.05] tracking-[-0.02em] md:max-w-[14rem] md:text-[2rem]">Upvas ka farali stock</h2>
        <p className="relative z-10 mb-3 mt-1.5 text-[13px] md:text-[15px]">Chivda, chips and aata</p>
        <span className={cx(PILL, "bg-[#3a1018]")}>
          See fasting packs <Go />
        </span>
        <Packs
          packs={[
            { file: "farali-1", className: "-right-3.5 bottom-9 h-[7.875rem] w-24 rotate-[11deg] md:bottom-3.5 md:right-10 md:h-44 md:w-36" },
            { file: "farali-2", className: "-bottom-1 right-[3.25rem] h-[7.875rem] w-24 -rotate-[9deg] md:bottom-2 md:right-64 md:h-44 md:w-36" },
            { file: "farali-3", className: "-bottom-6 right-2 h-[7.875rem] w-24 rotate-2 md:-bottom-3.5 md:right-36 md:h-44 md:w-36" },
          ]}
        />
      </Link>
    </section>
  );
}

/** Promo card: real pack shots (white backgrounds multiply into the tint) beside a short headline. */
function Promo({ href, title, sub, cta, tone, packs }: { href: string; title: string; sub: string; cta: string; tone: string; packs: string[] }) {
  return (
    <Link href={href} className={`group relative isolate flex h-full min-h-[12.5rem] overflow-hidden rounded-3xl p-5 md:min-h-52 ${tone}`}>
      <span className="relative z-10 flex max-w-[54%] flex-col">
        <span className="font-display text-[1.25rem] font-extrabold leading-[1.08] tracking-[-0.02em] text-ink-900 md:text-[1.625rem]">{title}</span>
        <span className="mb-3 mt-1.5 line-clamp-2 text-[13px] leading-snug text-ink-700 md:line-clamp-3">{sub}</span>
        <span className={cx(PILL, "bg-ink-900")}>
          {cta} <Go />
        </span>
      </span>
      <span aria-hidden className="absolute -right-10 -top-10 -z-10 size-48 rounded-full bg-white/45 blur-2xl" />
      <span aria-hidden className="absolute inset-y-0 right-0 w-[46%]">
        {packs.slice(0, 2).map((src, i) => (
          <span
            key={src}
            className="float absolute aspect-square mix-blend-multiply transition-[translate,scale] duration-500 ease-out group-hover:-translate-y-1.5 group-hover:scale-105 motion-reduce:transform-none"
            style={i ? { width: "58%", left: "2%", top: "8%", rotate: "-10deg", zIndex: 0, animationDelay: "-2.6s" } : { width: "76%", right: "2%", bottom: "4%", rotate: "5deg", zIndex: 1 }}
          >
            <Image src={src} alt="" fill sizes="200px" className="object-contain" />
          </span>
        ))}
      </span>
    </Link>
  );
}
