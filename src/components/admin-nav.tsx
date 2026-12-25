"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef } from "react";
import { authClient } from "@/lib/auth-client";
import { cx, Icon } from "./ui";

type IconName = Parameters<typeof Icon>[0]["name"];
type Item = [href: string, label: string, icon: IconName];

/** The one list of admin sections, grouped by the job being done. */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Daily work",
    items: [
      ["/admin", "Home", "home"],
      ["/admin/orders", "Orders", "receipt"],
      ["/admin/payments", "Payments", "wallet"],
      ["/admin/delivery", "Delivery", "truck"],
    ],
  },
  {
    title: "Items in the shop",
    items: [
      ["/admin/products", "Products", "cart"],
      ["/admin/categories", "Categories", "grid"],
      ["/admin/brands", "Brands", "star"],
      ["/admin/inventory", "Stock", "box"],
    ],
  },
  {
    title: "Offers & home page",
    items: [
      ["/admin/coupons", "Coupons", "tag"],
      ["/admin/storefront", "Home page", "store"],
      ["/admin/reviews", "Reviews", "gift"],
    ],
  },
  {
    title: "People",
    items: [
      ["/admin/customers", "Customers", "users"],
      ["/admin/support", "Support", "phone"],
      ["/admin/team", "Admins", "shield"],
    ],
  },
  {
    title: "Business",
    items: [
      ["/admin/reports", "Reports", "chart"],
      ["/admin/settings", "Settings", "settings"],
      ["/admin/content", "Policy pages", "doc"],
      ["/admin/audit", "Activity log", "history"],
    ],
  },
];

/** Everything that can be created, in plain words. `?add=1` opens that page's add form. */
const ADD: [href: string, label: string, hint: string, icon: IconName][] = [
  ["/admin/products/new", "Product", "Photo, price and stock in one form", "cart"],
  ["/admin/inventory", "Stock that arrived", "Pick the pack, then add the quantity", "box"],
  ["/admin/categories?add=1", "Category", "A shelf such as Namkeen or Sweets", "grid"],
  ["/admin/brands?add=1", "Brand", "The maker of a product", "star"],
  ["/admin/coupons?add=1", "Coupon", "A discount code for customers", "tag"],
  ["/admin/team", "Admin", "Someone else who can manage the shop", "shield"],
];

const useActive = () => {
  const path = usePathname();
  return (h: string) => (h === "/admin" ? path === h : path.startsWith(h));
};

function useSignOut() {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    router.replace("/login");
  };
}

/** Desktop: one sidebar with headed groups. */
export function AdminSidebar() {
  const active = useActive();
  const signOut = useSignOut();
  const row = "flex min-h-9 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors";
  return (
    <aside aria-label="Admin sections" className="no-print scrollbar-none sticky top-20 hidden h-[calc(100dvh-6rem)] w-56 shrink-0 overflow-y-auto rounded-3xl bg-white p-2 ring-1 ring-black/5 md:block">
      {GROUPS.map((g) => (
        <nav key={g.title} aria-label={g.title} className="mb-3">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-500">{g.title}</p>
          {g.items.map(([h, l, i]) => (
            <Link key={h} href={h} aria-current={active(h) ? "page" : undefined} className={cx(row, active(h) ? "bg-ink-900 text-white" : "text-ink-700 hover:bg-cream-100")}>
              <Icon name={i} className="size-[18px]" />
              {l}
            </Link>
          ))}
        </nav>
      ))}
      <div className="border-t border-cream-200 pt-2">
        <Link href="/" className={cx(row, "text-ink-700 hover:bg-cream-100")}>
          <Icon name="store" className="size-[18px]" /> View shop
        </Link>
        <button type="button" onClick={signOut} className={cx(row, "w-full cursor-pointer text-danger-600 hover:bg-danger-50")}>
          <Icon name="logout" className="size-[18px]" /> Sign out
        </button>
      </div>
    </aside>
  );
}

/** A bottom sheet (native <dialog>) opened by its trigger; any link inside closes it. */
export function Sheet({ title, button, buttonClass, children }: { title: string; button: React.ReactNode; buttonClass: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => ref.current?.close();
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} aria-haspopup="dialog" className={buttonClass}>
        {button}
      </button>
      <dialog ref={ref} className="sheet" aria-label={title} onClick={(e) => (e.target === ref.current || (e.target as Element).closest("a")) && close()}>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <p className="font-display text-lg font-bold">{title}</p>
            <button type="button" onClick={close} aria-label="Close" className="grid size-11 cursor-pointer place-items-center rounded-full bg-cream-200">
              <Icon name="close" className="size-4" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}

function AddSheet({ button, buttonClass }: { button: React.ReactNode; buttonClass: string }) {
  return (
    <Sheet title="What do you want to add?" button={button} buttonClass={buttonClass}>
      <ul className="space-y-2">
        {ADD.map(([h, label, hint, icon]) => (
          <li key={label}>
            <Link href={h} className="flex min-h-16 items-center gap-3 rounded-2xl bg-cream-100 px-3 hover:bg-cream-200">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-burgundy-600">
                <Icon name={icon} className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <b className="block text-[15px] text-ink-900">{label}</b>
                <span className="block text-xs text-ink-500">{hint}</span>
              </span>
              <Icon name="chevron" className="size-4 text-ink-500" />
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** Desktop header button; phones use the one in the bottom bar. */
export function AdminAddButton() {
  return (
    <AddSheet
      buttonClass="hidden h-11 cursor-pointer items-center gap-2 rounded-full bg-burgundy-600 px-4 text-sm font-semibold text-white hover:bg-burgundy-700 md:inline-flex"
      button={
        <>
          <Icon name="plus" className="size-4" /> Add
        </>
      }
    />
  );
}

/** Phones: the daily jobs and "Add" sit under the thumb; everything else is in "More". */
export function AdminBottomNav() {
  const active = useActive();
  const signOut = useSignOut();
  const tab = (on: boolean) => cx("flex h-16 cursor-pointer flex-col items-center justify-center gap-0.5 text-xs font-medium", on ? "text-ink-900" : "text-ink-500");
  const pill = (on: boolean) => cx("grid h-7 w-12 place-items-center rounded-full", on && "bg-ink-900 text-white");
  const link = ([h, l, i]: Item) => (
    <Link key={h} href={h} aria-current={active(h) ? "page" : undefined} className={tab(active(h))}>
      <span className={pill(active(h))}>
        <Icon name={i} className="size-5" />
      </span>
      {l}
    </Link>
  );
  const [home, orders, payments] = GROUPS[0].items;
  const inMore = GROUPS.flatMap((g) => g.items).some(([h]) => active(h) && ![home, orders, payments].some(([x]) => x === h));
  return (
    <nav aria-label="Admin shortcuts" className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-black/5 bg-white/95 pb-[var(--safe-bottom)] backdrop-blur md:hidden">
      {link(home)}
      {link(orders)}
      <AddSheet
        buttonClass={tab(false)}
        button={
          <>
            <span className="-mt-3 grid size-12 place-items-center rounded-full bg-burgundy-600 text-white shadow-lg shadow-burgundy-800/30">
              <Icon name="plus" className="size-6" />
            </span>
            Add
          </>
        }
      />
      {link(payments)}
      <Sheet
        title="All sections"
        buttonClass={tab(inMore)}
        button={
          <>
            <span className={pill(inMore)}>
              <Icon name="menu" className="size-5" />
            </span>
            More
          </>
        }
      >
        {GROUPS.map((g) => (
          <div key={g.title}>
            <p className="pb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">{g.title}</p>
            <ul className="grid grid-cols-4 gap-2">
              {g.items.map(([h, l, i]) => (
                <li key={h}>
                  <Link href={h} aria-current={active(h) ? "page" : undefined} className={cx("flex h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl text-center text-[11px] font-medium leading-tight", active(h) ? "bg-ink-900 text-white" : "bg-cream-100 text-ink-900")}>
                    <Icon name={i} className="size-5" />
                    {l}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Link href="/" className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cream-300 font-semibold">
            <Icon name="store" className="size-5" /> View shop
          </Link>
          <button type="button" onClick={signOut} className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-cream-300 font-semibold text-danger-600">
            <Icon name="logout" className="size-5" /> Sign out
          </button>
        </div>
      </Sheet>
    </nav>
  );
}
