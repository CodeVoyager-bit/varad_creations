"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { signOut } from "@/lib/auth-client";
import { ask } from "./confirm-box";
import { cx, Icon, offline } from "./ui";

/** Next keeps recent pages mounted, so leaving an account needs a full load or its details stay for the next person. */
export async function leave(to = "/") {
  const failed = await signOut().then(() => null, offline);
  if (!failed) return window.location.replace(to);
  if (await ask({ title: "You’re still signed in", body: failed.error, yes: "Try again" })) await leave(to);
}

const MENU = [
  { href: "/orders", label: "My orders", hint: "Track or buy again", icon: "box", tint: "bg-burgundy-50 text-burgundy-600" },
  { href: "/saved", label: "Saved items", hint: "Snacks you liked", icon: "heart", tint: "bg-saffron-50 text-saffron-700" },
  { href: "/account/addresses", label: "Addresses", hint: "Where we deliver", icon: "pin", tint: "bg-leaf-50 text-leaf-600" },
  { href: "/account/help", label: "Help & privacy", hint: "Ask us anything", icon: "phone", tint: "bg-info-50 text-info-700" },
  { href: "/account/settings", label: "Settings", hint: "Name, password, notifications", icon: "settings", tint: "bg-cream-200 text-ink-700" },
] as const;

const well = "grid size-10 shrink-0 place-items-center rounded-xl";
const row = "flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left font-semibold active:bg-cream-100";

/** The account menu: a side list on computers and, with `hub`, large tiles on the phone's account page. */
export function AccountNav({ hub }: { hub?: boolean }) {
  const path = usePathname();
  const [leaving, start] = useTransition();
  const out = { type: "button" as const, disabled: leaving, onClick: () => start(() => leave()) };

  if (hub)
    return (
      <nav aria-label="My account" className="space-y-3">
        <ul className="grid grid-cols-2 gap-3">
          {MENU.slice(0, 4).map((m) => (
            <li key={m.href}>
              <Link href={m.href} className="block h-full rounded-2xl bg-white p-4 shadow-[var(--shadow-card)] transition-transform active:scale-[0.98]">
                <span className={cx(well, m.tint)}>
                  <Icon name={m.icon} />
                </span>
                <span className="mt-3 block font-semibold">{m.label}</span>
                <span className="block text-xs text-ink-500">{m.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
        <ul className="divide-y divide-cream-200 overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-card)]">
          {MENU.slice(4).map((m) => (
            <li key={m.href}>
              <Link href={m.href} className={row}>
                <span className={cx(well, m.tint)}>
                  <Icon name={m.icon} />
                </span>
                <span className="flex-1">
                  {m.label}
                  <span className="block text-xs font-normal text-ink-500">{m.hint}</span>
                </span>
                <Icon name="chevron" className="size-5 text-ink-300" />
              </Link>
            </li>
          ))}
          <li>
            <button {...out} className={row}>
              <span className={cx(well, "bg-cream-200 text-ink-700")}>
                <Icon name="logout" />
              </span>
              {leaving ? "Signing out…" : "Sign out"}
            </button>
          </li>
        </ul>
      </nav>
    );

  const side = "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left text-[15px]";
  return (
    <nav aria-label="My account" className="rounded-2xl bg-white p-2 shadow-[var(--shadow-card)]">
      <ul className="space-y-0.5">
        {[{ href: "/account", label: "My account", icon: "user" } as const, ...MENU].map((m) => {
          const here = path === m.href || (m.href !== "/account" && path.startsWith(`${m.href}/`));
          return (
            <li key={m.href}>
              <Link href={m.href} aria-current={here ? "page" : undefined} className={cx(side, here ? "bg-burgundy-50 font-semibold text-burgundy-700" : "font-medium text-ink-700 hover:bg-cream-100")}>
                <Icon name={m.icon} /> {m.label}
              </Link>
            </li>
          );
        })}
        <li className="border-t border-cream-200 pt-1">
          <button {...out} className={cx(side, "font-medium text-ink-700 hover:bg-cream-100")}>
            <Icon name="logout" /> {leaving ? "Signing out…" : "Sign out"}
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** On phones, the way back from a page inside the account. */
export function BackToAccount() {
  if (!usePathname().startsWith("/account/")) return null;
  return (
    <Link href="/account" className="-ml-1 mb-1 inline-flex min-h-11 items-center gap-1 pr-3 text-sm font-semibold text-burgundy-700 md:hidden">
      <Icon name="back" className="size-4" /> My account
    </Link>
  );
}
