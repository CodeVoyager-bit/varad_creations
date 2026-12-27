"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { applyStockSheetA, previewStockSheetA } from "@/app/actions/admin";
import type { SheetPack } from "@/server/stock-sheet";
import { Button, fmtDate, Icon, Notice, offline, Spinner } from "./ui";

const packs = (n: number) => `${n} ${n === 1 ? "pack" : "packs"}`;

/** Count the whole shop in one spreadsheet: download, fill in, upload, check what changes, then save. */
export function StockSheet() {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [plan, setPlan] = useState<SheetPack[] | null>(null);
  const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const choose = (chosen: File) =>
    start(async () => {
      setPlan(null);
      setNote(null);
      if (chosen.size > 300_000) return setNote({ tone: "bad", text: "That file is too big for a stock sheet." });
      const text = await chosen.text();
      const r = await previewStockSheetA(text).catch(offline);
      if (!r.ok) return setNote({ tone: "bad", text: r.error });
      setFile({ name: chosen.name, text });
      setPlan(r.data!);
    });
  const save = () =>
    start(async () => {
      const r = await applyStockSheetA(file!.text).catch(offline);
      setNote(r.ok ? { tone: "good", text: r.message! } : { tone: "bad", text: r.error });
      if (!r.ok) return;
      setPlan(null);
      router.refresh();
    });

  const errors = plan?.filter((p) => p.outcome === "error") ?? [];
  const changes = plan?.filter((p) => p.outcome === "change") ?? [];
  const same = (plan?.length ?? 0) - errors.length - changes.length;
  return (
    <div className="space-y-4 text-sm">
      <ol className="list-decimal space-y-3 pl-5 marker:font-semibold">
        <li>
          <a href="/admin/inventory/sheet" download className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-burgundy-600/30 bg-white px-4 font-semibold text-burgundy-700 hover:bg-burgundy-50">
            <Icon name="doc" className="size-4" /> Download the stock sheet
          </a>
        </li>
        <li>
          Open it in Excel or Google Sheets. For each pack you count, fill in <b>count</b>, <b>batch_no</b> and <b>expiry_date</b> (like 31-Mar-2027). Two batches of one pack? Copy its row. Packs you leave without a count don’t change.
        </li>
        <li>
          Save it as <b>CSV</b> and choose it here. You’ll see what changes before anything is saved.
          <label className="mt-2 flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl bg-burgundy-600 px-4 font-semibold text-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-saffron-500 hover:bg-burgundy-700">
            <Icon name="upload" className="size-4" /> Choose the filled-in sheet
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={pending}
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                e.target.value = ""; // so the same file can be chosen again after a correction
                if (chosen) choose(chosen);
              }}
            />
          </label>
        </li>
      </ol>
      <div aria-live="polite" className="space-y-3">
        {pending && <Spinner label={plan ? "Saving…" : "Reading the sheet…"} />}
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {plan && (
          <p className="font-semibold text-ink-900">
            {file?.name}: {packs(changes.length)} will change{same > 0 && `, ${packs(same)} already match`}
            {errors.length > 0 && `, ${packs(errors.length)} can’t be used yet`}.
          </p>
        )}
      </div>
      {errors.length > 0 && (
        <Notice tone="bad" title="Fix these in the sheet and upload it again">
          <ul className="list-disc space-y-1 pl-5">
            {errors.map((p) => (
              <li key={p.sku}>
                <b>{p.name}</b>: {p.error}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {changes.length > 0 && (
        <>
          <div tabIndex={0} role="region" aria-label="What will change" className="max-h-[60dvh] overflow-auto rounded-xl bg-white">
            <table className="stack w-full">
              <thead className="sticky top-0 bg-white text-left text-xs uppercase text-ink-500">
                <tr>
                  <th className="p-3">Pack</th>
                  <th className="p-3 text-right">Now</th>
                  <th className="p-3 text-right">New</th>
                  <th className="p-3">Batches</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((p) => (
                  <tr key={p.sku} className="border-t border-cream-100 align-top">
                    <td className="p-3 font-semibold text-ink-900">{p.name}</td>
                    <td data-label="Now" className="p-3 text-right tabular-nums">{p.from}</td>
                    <td data-label="New" className="p-3 text-right font-bold tabular-nums">{p.to}</td>
                    <td className="col-span-2 p-3 text-ink-700">
                      {p.batches.length
                        ? p.batches.map((b, i) => (
                            <span key={i} className="block">
                              {b.qty} × {b.batchNo}
                              {b.expiryDate && `, expires ${fmtDate(b.expiryDate, false)}`}
                            </span>
                          ))
                        : "Out of stock"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="button" onClick={save} disabled={pending}>
            Update {packs(changes.length)}
          </Button>
        </>
      )}
    </div>
  );
}
