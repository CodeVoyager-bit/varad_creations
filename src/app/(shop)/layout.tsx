import { cacheLife } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { Analytics } from "@/components/analytics";
import { Logo, RoundLogo } from "@/components/logo";
import { SearchBox } from "@/components/search-box";
import { AccountMenu, BottomNav, CartBar, CartButton, DesktopNav, LocationPill } from "@/components/shop-chrome";
import { InstallLink } from "@/components/shopper-extras";
import { Icon } from "@/components/ui";
import { Skyline } from "@/components/skyline";
import { pauseNotice } from "@/lib/settings-defaults";
import { getSettings, type PublicSettings } from "@/server/storefront";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  const paused = pauseNotice(s);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      {/* on phones the first row (2.75rem) scrolls away with the page and only the search and cart stay */}
      <header style={{ viewTransitionName: "site-header" }} className="header-elevate no-print sticky top-0 z-30 border-b border-black/[0.06] bg-white/95 pt-[var(--safe-top)] backdrop-blur-md max-md:-top-11 max-md:has-[[data-first-row]_:focus-visible]:top-0">
        <div data-first-row className="mx-auto flex max-w-7xl items-center gap-3 px-4 max-md:h-11 max-md:pt-1.5 md:py-3 lg:gap-5">
          <Logo name={s.businessName} logoUrl={s.logoUrl} />
          <div className="min-w-0 max-w-56 max-md:ml-auto md:max-lg:hidden">
            <LocationPill areasLabel={s.service.areasLabel} windowHours={s.delivery.windowHours} />
          </div>
          <SearchBox className="hidden flex-1 md:flex" />
          <div className="ml-auto hidden items-center gap-1 md:flex">
            <DesktopNav />
            <Suspense fallback={<span aria-hidden className="block h-9 w-24 rounded-lg bg-cream-200" />}>
              <AccountMenu />
            </Suspense>
            <Link href="/saved" aria-label="Saved items" className="grid size-11 place-items-center rounded-full text-ink-900 hover:bg-cream-200">
              <Icon name="heart" className="size-6" />
            </Link>
            <CartButton />
          </div>
        </div>
        <div className="flex items-center gap-1 py-1.5 pl-4 pr-2 md:hidden">
          <SearchBox className="flex min-w-0 flex-1" />
          <CartButton />
        </div>
      </header>
      {paused && (
        <p role="status" className="no-print bg-saffron-50 px-4 py-2.5 text-center text-sm font-semibold text-saffron-700">
          {paused}
        </p>
      )}
      <main id="main" className="flex-1 pb-36 md:pb-16">
        {children}
      </main>
      <Footer s={s} />
      {/* usePathname() is request data on dynamic routes, so these stream in */}
      <Suspense>
        <CartBar />
        <BottomNav />
      </Suspense>
      <Analytics />
    </>
  );
}

async function Footer({ s }: { s: PublicSettings }) {
  "use cache";
  cacheLife("days");
  const a = s.address;
  const links = [
    ["/about", "About us"],
    ["/contact", "Contact us"],
    ["/faq", "FAQ"],
    ["/shipping-policy", "Shipping & delivery"],
    ["/cancellation-refund-policy", "Cancellation & refunds"],
    ["/payment-information", "Payments"],
    ["/terms", "Terms & conditions"],
    ["/privacy-policy", "Privacy policy"],
    ["/grievance-redressal", "Grievance redressal"],
  ];
  return (
    <footer className="no-print mt-8 border-t border-black/[0.06] bg-white pb-28 text-ink-700 md:pb-0">
      <div className="mx-auto max-w-6xl px-4 pt-10">
        <p className="max-w-xl font-display text-2xl font-extrabold leading-tight tracking-[-0.02em] text-ink-900 md:text-3xl">
          Indori swad, <span className="text-burgundy-600">ab Pune aur PCMC mein.</span>
        </p>
        <Skyline draw className="mt-6 h-auto w-full max-w-3xl text-ink-300" />
      </div>
      <div className="mx-auto grid grid-cols-1 max-w-6xl gap-8 border-t border-black/[0.06] px-4 py-10 md:grid-cols-3">
        <div className="space-y-2 text-sm">
          {s.logoUrl ? <p className="font-display text-xl font-bold text-ink-900">{s.businessName}</p> : <RoundLogo name={s.businessName} className="-ml-1 size-44" />}
          <p>{s.tagline}.</p>
          <p>
            {a.line1}
            {a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode}
          </p>
          {s.openingHours && <p>Hours: {s.openingHours}</p>}
          {s.fssaiLicence && <p>FSSAI Reg./Lic. No. {s.fssaiLicence}</p>}
          {s.gstin && <p>GSTIN {s.gstin}</p>}
        </div>
        <nav aria-label="Policies" className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className="py-1.5 text-ink-700 hover:text-burgundy-700 hover:underline">
              {label}
            </Link>
          ))}
        </nav>
        <div className="space-y-1 text-sm">
          <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="flex min-h-11 items-center gap-2 text-base font-bold text-ink-900">
            <Icon name="phone" className="size-4 text-burgundy-600" /> {s.phone}
          </a>
          <a href={`https://wa.me/${s.whatsapp}`} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-2 hover:text-burgundy-700 hover:underline">
            <Icon name="whatsapp" className="size-4 text-leaf-600" /> Chat on WhatsApp
          </a>
          {s.instagram && (
            <a href={s.instagram} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-2 hover:text-burgundy-700 hover:underline">
              <Icon name="instagram" className="size-4 text-burgundy-600" /> Instagram
            </a>
          )}
          {s.mapsUrl && (
            <a href={s.mapsUrl} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-2 hover:text-burgundy-700 hover:underline">
              <Icon name="pin" className="size-4 text-burgundy-600" /> Find the shop on Google Maps
            </a>
          )}
          <InstallLink />
          <p className="pt-1 text-xs text-ink-500">Delivering across {s.service.areasLabel}. Delivery within {s.delivery.windowHours} hours of order confirmation.</p>
        </div>
      </div>
      <p className="border-t border-black/[0.06] py-4 text-center text-xs text-ink-500">
        © {new Date().getFullYear()} {s.legalName ?? s.businessName}. Brand names belong to their respective owners.
      </p>
    </footer>
  );
}
