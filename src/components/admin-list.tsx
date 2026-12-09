import Image from "next/image";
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
              {title} {hidden && <Badge>Hidden</Badge>}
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
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-sm font-semibold text-ink-700 [&::-webkit-details-marker]:hidden">
        {label}
        <Icon name="down" className="size-4" />
      </summary>
      <div className="grid gap-3 border-t border-cream-200 p-3 sm:grid-cols-2">{children}</div>
    </details>
  );
}
