"use client";
import Image from "next/image";
import { type ReactNode, useState } from "react";
import { beginPacking, orderReady } from "@/app/actions/admin";
import { useDraft } from "@/lib/draft";
import { ActionButton } from "./admin-ui";
import { PackArt } from "./product-card";
import { cx } from "./ui";

export type PackLine = { key: string; name: string; brand: string; label: string; image?: string; qty: number; pick: { n: number; batchNo: string; expiry?: string; daysLeft?: number }[]; short: number };

/**
 * What goes in the bag: a row to tap for each item, and the next step pinned under the thumb. The ticks are only a
 * help for the packer and stay on this device; stock changes when the order is marked ready. On paper: empty boxes.
 * `children`: what comes between the items and the button.
 */
export function PackLines({ orderId, step, title, lines, children }: { orderId: string; step: "start" | "pack" | null; title: string; lines: PackLine[]; children: ReactNode }) {
  const [ticked, setTicked] = useState<string[]>([]);
  useDraft(`packed:${orderId}`, ticked, setTicked, [], 2 * 24 * 60);
  const packed = lines.filter((l) => ticked.includes(l.key)).length;
  const all = packed === lines.length;
  const units = lines.reduce((n, l) => n + l.qty, 0);
  return (
    <>
      <section aria-labelledby="pack-items" className="print:order-3">
        <h2 id="pack-items" className="flex items-baseline justify-between gap-3 text-lg font-semibold text-ink-900">
          {title}
          <span className="text-sm font-normal text-ink-500">
            {units} {units === 1 ? "pack" : "packs"} in all
          </span>
        </h2>
        <ul className="mt-2 divide-y divide-cream-200 overflow-hidden rounded-2xl border border-cream-300 print:rounded-none print:border-x-0">
          {lines.map((l) => (
            <li key={l.key} className="break-inside-avoid">
              <label className={cx("block p-3 print:px-0", step === "pack" && "cursor-pointer select-none has-checked:bg-leaf-50 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2")}>
                <span className="flex items-center gap-3">
                  {step === "pack" && <input type="checkbox" checked={ticked.includes(l.key)} onChange={(e) => setTicked(e.target.checked ? [...ticked, l.key] : ticked.filter((k) => k !== l.key))} className="size-7 shrink-0 accent-leaf-600 print:hidden" />}
                  <span aria-hidden className="hidden size-6 shrink-0 rounded border-2 border-black print:block" />
                  <span aria-hidden className="relative block size-12 shrink-0 overflow-hidden rounded-xl bg-cream-50 print:hidden">
                    {l.image ? <Image src={l.image} alt="" fill sizes="48px" className="object-contain" /> : <PackArt name={l.name} brand={l.brand} className="size-full" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-base leading-snug text-ink-900">{l.name}</b>
                    <span className="block text-sm text-ink-700">
                      {l.brand} · <b className="whitespace-nowrap">{l.label}</b>
                    </span>
                  </span>
                  {/* more than one is what gets missed, so it stands out */}
                  <b className={cx("grid h-12 min-w-12 shrink-0 place-items-center rounded-xl px-2 text-2xl font-extrabold tabular-nums print:border-2 print:border-black print:bg-white print:text-black", l.qty > 1 ? "bg-ink-900 text-white" : "bg-cream-200 text-ink-900")}>
                    <span>
                      <span className="sr-only">Quantity </span>
                      {l.qty}
                    </span>
                  </b>
                </span>
                {/* on a line of its own, or a batch number has no room on a phone */}
                <span className="mt-2 block space-y-1 text-sm text-ink-700 print:pl-9">
                  {l.pick.map((p) => (
                    <span key={p.batchNo} className="block">
                      {l.pick.length > 1 && <b className="text-ink-900">{p.n} from </b>}
                      {l.pick.length > 1 ? "batch" : "Batch"} <b className="break-words text-ink-900">{p.batchNo}</b>
                      {p.expiry && <span className="whitespace-nowrap"> · expires {p.expiry}</span>}
                      {p.daysLeft !== undefined && <span className="block font-semibold text-danger-600">Only {p.daysLeft === 1 ? "1 day" : `${p.daysLeft} days`} left</span>}
                    </span>
                  ))}
                  {l.short > 0 && <span className="block font-semibold text-danger-600">{l.pick.length ? `${l.short} more: no batch` : "No batch"} in the stock records. Check the shelf and the date.</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>
      {children}
      {step && (
        // clear of the menu bar and its raised Add button
        <div className="no-print sticky bottom-[calc(5.25rem+var(--safe-bottom))] z-20 space-y-2 rounded-2xl border border-cream-300 bg-white p-3 shadow-lg md:bottom-4">
          {step === "start" ? (
            <ActionButton block size="lg" action={beginPacking.bind(null, orderId)}>
              Start packing
            </ActionButton>
          ) : (
            <>
              <p role="status" className="flex items-center gap-3 text-sm font-semibold text-ink-900">
                <span className="shrink-0">{all ? "All items packed" : `${packed} of ${lines.length} packed`}</span>
                <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-cream-200">
                  <span className="block h-full rounded-full bg-leaf-600 transition-[width] motion-reduce:transition-none" style={{ width: `${(packed / lines.length) * 100}%` }} />
                </span>
              </p>
              <ActionButton
                block
                size="lg"
                variant={all ? "success" : "secondary"}
                action={orderReady.bind(null, orderId)}
                confirm={{
                  title: all ? "Is the order packed and checked?" : `${lines.length - packed} of ${lines.length} items aren’t ticked`,
                  body: `${all ? "" : "Mark the order ready anyway? "}The packs come off your stock now, earliest expiry first.`,
                  yes: "Yes, it’s ready",
                  no: "Keep packing",
                }}
              >
                Mark ready for dispatch
              </ActionButton>
            </>
          )}
        </div>
      )}
    </>
  );
}
