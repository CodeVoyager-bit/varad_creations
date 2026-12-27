import Image from "next/image";
import Link from "next/link";
import { Badge, Card, Icon } from "./ui";

/** "+ Add …" that opens its form in place. */
export function AddPanel({ label, open, children }: { label: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-3xl bg-white ring-1 ring-black/5">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 font-semibold text-burgundy-700 [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 place-items-center rounded-full bg-burgundy-600 text-white">
          <Icon name="plus" className="size-5 transition-transform group-open:rotate-45" />
        </span>
        {label}
      </summary>
      <div className="border-t border-cream-200 p-4">{children}</div>
    </details>
  );
}

/** One row per thing: picture, name, a plain-words summary; tap to edit. One open at a time. */
export function ItemRow({ group, image, title, summary, hidden, children }: { group: string; image?: string; title: string; summary: string; hidden?: boolean; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <details name={group} className="group">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
          <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-[var(--color-tile)] font-display text-lg font-bold text-burgundy-600">
            {image ? <Image src={image} alt="" fill sizes="48px" className="object-contain p-1" /> : title[0]}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 font-semibold text-ink-900">
              <span className="min-w-0">{title}</span> {hidden && <Badge>Hidden</Badge>}
            </span>
            <span className="block text-sm text-ink-500">{summary}</span>
          </span>
          <span className="rounded-full bg-cream-100 px-3 py-1.5 text-sm font-semibold text-ink-700 group-open:bg-ink-900 group-open:text-white">
            <span className="group-open:hidden">Edit</span>
            <span className="hidden group-open:inline">Close</span>
          </span>
        </summary>
        <div className="border-t border-cream-200 p-4">{children}</div>
      </details>
    </Card>
  );
}

/** Fields most people never need, out of the way but still saved with the form. */
export function MoreOptions({ label = "More options", children }: { label?: string; children: React.ReactNode }) {
  return (
    <details className="rounded-2xl border border-cream-300">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-ink-700 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{label}</span>
        <Icon name="down" className="size-4 shrink-0" />
      </summary>
      <div className="grid grid-cols-1 gap-3 border-t border-cream-200 p-3 sm:grid-cols-2">{children}</div>
    </details>
  );
}

type Query = Record<string, string | string[] | undefined>;
/** How many rows a list shows: one page, or as many as its "Show more" links have asked for (?n=). */
export const listSize = (query: Query, page: number) => Math.min(5000, Math.max(page, Math.trunc(Number(query.n)) || 0));

/** Under a list that isn't shown whole: how much of it this is, and the rest one tap away. */
export function More({ shown, total, query, page }: { shown: number; total: number; query: Query; page: number }) {
  if (shown >= total) return total > page ? <p className="py-2 text-center text-sm text-ink-500">All {total.toLocaleString("en-IN")} shown</p> : null;
  const next = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  next.set("n", String(shown + page));
  return (
    <p className="flex flex-wrap items-center justify-center gap-3 py-2 text-sm text-ink-500">
      Showing {shown.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      <Link href={`?${next}`} replace scroll={false} className="inline-flex h-11 items-center rounded-xl border border-burgundy-600/30 bg-white px-4 font-semibold text-burgundy-700 hover:bg-burgundy-50">
        Show {Math.min(page, total - shown).toLocaleString("en-IN")} more
      </Link>
    </p>
  );
}

/** The same for lists kept short without counting them all. */
export const Older = ({ href }: { href: string }) => (
  <p className="py-2 text-center">
    <Link href={href} replace scroll={false} className="inline-flex h-11 items-center rounded-xl border border-burgundy-600/30 bg-white px-4 text-sm font-semibold text-burgundy-700 hover:bg-burgundy-50">
      Show older ones
    </Link>
  </p>
);
