import { Suspense } from "react";
import { AccountNav, BackToAccount } from "@/components/account-nav";

/** Account and orders share one frame: a side menu on computers. On phones /account itself is the menu. */
export default function MeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-4 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:items-start md:gap-6 md:py-6">
      <aside className="no-print sticky top-24 hidden md:block">
        {/* usePathname() is request data on /orders/[id], so these stream in */}
        <Suspense>
          <AccountNav />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <Suspense>
          <BackToAccount />
        </Suspense>
        {children}
      </div>
    </div>
  );
}
