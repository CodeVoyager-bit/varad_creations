"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef } from "react";
import { authClient } from "@/lib/auth-client";
import { cx, Icon } from "./ui";

type IconName = Parameters<typeof Icon>[0]["name"];

/** Daily operations: the top pill bar. */
const PRIMARY: [string, string][] = [
  ["/admin", "Overview"],
  ["/admin/orders", "Orders"],
  ["/admin/payments", "Payments"],
  ["/admin/delivery", "Delivery"],
  ["/admin/inventory", "Inventory"],
  ["/admin/products", "Products"],
];

/** Setup and records: the side rail. */
const SECONDARY: [string, string, IconName][] = [
  ["/admin/catalog", "Catalog", "grid"],
  ["/admin/coupons", "Coupons", "tag"],
  ["/admin/customers", "Customers", "users"],
  ["/admin/reviews", "Reviews", "star"],
  ["/admin/support", "Support", "phone"],
  ["/admin/storefront", "Storefront", "store"],
  ["/admin/content", "Policies", "doc"],
  ["/admin/reports", "Reports", "chart"],
  ["/admin/audit", "Audit", "history"],
  ["/admin/settings", "Settings", "settings"],
  ["/admin/team", "Admins", "shield"],
];

const useActive = () => {
  const path = usePathname();
  return (h: string) => (h === "/admin" ? path === h : path.startsWith(h));
};

export function AdminTopNav() {
  const active = useActive();
  return (
    <nav aria-label="Admin sections" className="hidden items-center gap-0.5 rounded-full bg-white p-1 ring-1 ring-black/5 md:flex">
      {PRIMARY.map(([h, l]) => (
        <Link
          key={h}
          href={h}
          aria-current={active(h) ? "page" : undefined}
          className={cx("rounded-full px-3.5 py-2 text-sm font-medium transition-colors lg:px-4", active(h) ? "bg-ink-900 text-white" : "text-ink-700 hover:bg-cream-100")}
        >
          {l}
        </Link>
      ))}
    </nav>
  );
}

export function AdminRail() {
  const active = useActive();
  const router = useRouter();
  const item = (h: string, l: string, icon: IconName, on = active(h)) => (
    <Link
      key={h}
      href={h}
      aria-current={on ? "page" : undefined}
      className={cx("group flex w-full flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-medium", on ? "text-ink-900" : "text-ink-500 hover:text-ink-900")}
    >
      <span className={cx("grid size-9 place-items-center rounded-full transition-colors", on ? "bg-ink-900 text-white" : "group-hover:bg-cream-100")}>
        <Icon name={icon} className="size-5" />
      </span>
      {l}
    </Link>
  );
  return (
    <aside aria-label="Setup and records" className="no-print sticky top-24 hidden h-[calc(100dvh-7.5rem)] w-[4.75rem] shrink-0 flex-col gap-3 md:flex">
      <nav className="flex-1 overflow-y-auto rounded-[1.75rem] bg-white px-1.5 py-2 ring-1 ring-black/5 scrollbar-none">{SECONDARY.map(([h, l, i]) => item(h, l, i))}</nav>
      <div className="rounded-[1.75rem] bg-white px-1.5 py-2 ring-1 ring-black/5">
        {item("/", "Store", "store", false)}
        <button
          onClick={async () => {
            await authClient.signOut();
            router.replace("/login");
          }}
          className="group flex w-full cursor-pointer flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium text-ink-500 hover:text-danger-600"
        >
          <span className="grid size-10 place-items-center rounded-full group-hover:bg-danger-50">
            <Icon name="logout" className="size-5" />
          </span>
          Sign out
        </button>
      </div>
    </aside>
  );
}

/** Phones: the daily jobs sit under the thumb; everything else is one tap away in "More". */
const BOTTOM: [string, string, IconName][] = [
  ["/admin", "Home", "home"],
  ["/admin/orders", "Orders", "doc"],
  ["/admin/payments", "Payments", "wallet"],
  ["/admin/delivery", "Delivery", "truck"],
];
const MORE: [string, string, IconName][] = [["/admin/products", "Products", "cart"], ["/admin/inventory", "Stock", "box"], ...SECONDARY];

export function AdminBottomNav() {
  const active = useActive();
  const router = useRouter();
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  const tab = (on: boolean) => cx("flex h-16 cursor-pointer flex-col items-center justify-center gap-0.5 text-xs font-medium", on ? "text-ink-900" : "text-ink-500");
  const pill = (on: boolean) => cx("grid h-7 w-12 place-items-center rounded-full", on && "bg-ink-900 text-white");
  const inMore = MORE.some(([h]) => active(h));
  return (
    <>
      <nav aria-label="Admin sections" className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-black/5 bg-white/95 pb-[var(--safe-bottom)] backdrop-blur md:hidden">
        {BOTTOM.map(([h, l, i]) => (
          <Link key={h} href={h} aria-current={active(h) ? "page" : undefined} className={tab(active(h))}>
            <span className={pill(active(h))}>
              <Icon name={i} className="size-5" />
            </span>
            {l}
          </Link>
        ))}
        <button type="button" onClick={() => sheet.current?.showModal()} aria-haspopup="dialog" className={tab(inMore)}>
          <span className={pill(inMore)}>
            <Icon name="menu" className="size-5" />
          </span>
          More
        </button>
      </nav>
      <dialog ref={sheet} className="sheet" aria-label="All admin sections" onClick={(e) => e.target === sheet.current && close()}>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <p className="font-display text-lg font-bold">All sections</p>
            <button type="button" onClick={close} aria-label="Close" className="grid size-11 cursor-pointer place-items-center rounded-full bg-cream-200">
              <Icon name="close" className="size-4" />
            </button>
          </div>
          <ul className="grid grid-cols-3 gap-2">
            {MORE.map(([h, l, i]) => (
              <li key={h}>
                <Link href={h} onClick={close} aria-current={active(h) ? "page" : undefined} className={cx("flex h-20 flex-col items-center justify-center gap-1.5 rounded-2xl text-[13px] font-medium", active(h) ? "bg-ink-900 text-white" : "bg-cream-100 text-ink-900")}>
                  <Icon name={i} className="size-6" />
                  {l}
                </Link>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <Link href="/" onClick={close} className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cream-300 font-semibold">
              <Icon name="store" className="size-5" /> View store
            </Link>
            <button
              type="button"
              onClick={async () => {
                await authClient.signOut();
                router.replace("/login");
              }}
              className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-cream-300 font-semibold text-danger-600"
            >
              <Icon name="logout" className="size-5" /> Sign out
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
