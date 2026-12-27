import type { Metadata } from "next";
import { Logo } from "@/components/logo";
import { PageGone } from "@/components/page-gone";
import { getSettings } from "@/server/storefront";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default async function NotFound() {
  const s = await getSettings();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-cream-300 bg-cream-50 px-4 py-3">
        <div className="mx-auto max-w-4xl">
          <Logo name={s.businessName} logoUrl={s.logoUrl} />
        </div>
      </header>
      <main className="flex flex-1">
        <PageGone />
      </main>
    </div>
  );
}
