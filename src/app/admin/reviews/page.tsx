import Link from "next/link";
import { listSize, More } from "@/components/admin-list";
import { ActionButton } from "@/components/admin-ui";
import { Stars } from "@/components/reviews";
import { cx, fmtDate } from "@/components/ui";
import { reviewDecision } from "@/app/actions/admin";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Reviews" };

const PAGE = 50;
const TABS = [
  ["pending", "To check"],
  ["approved", "Published"],
  ["rejected", "Rejected"],
] as const;

export default async function Reviews({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = String(sp.tab ?? "pending");
  const tab = TABS.some(([k]) => k === q) ? (q as (typeof TABS)[number][0]) : "pending";
  const [list, counts] = await Promise.all([
    C.reviews.find({ status: tab }).sort({ createdAt: tab === "pending" ? 1 : -1 }).limit(listSize(sp, PAGE)).toArray(),
    C.reviews.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray(),
  ]);
  const products = await C.products.find({ _id: { $in: list.map((r) => r.productId) } }, { projection: { name: 1, slug: 1 } }).toArray();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Reviews</h1>
        <p className="text-sm text-ink-500">Ratings come only from customers whose order was delivered. Publish the genuine ones; reject spam or anything abusive.</p>
      </div>
      <nav aria-label="Review filters" className="scrollbar-none flex gap-1 overflow-x-auto">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/admin/reviews?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={cx("shrink-0 rounded-full px-3.5 py-2.5 text-sm font-semibold md:py-1.5", tab === k ? "bg-burgundy-600 text-white" : "bg-white")}>
            {l} ({counts.find((c) => c._id === k)?.n ?? 0})
          </Link>
        ))}
      </nav>
      {!list.length ? (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-ink-500 shadow-[var(--shadow-card)]">Nothing here.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((r) => {
            const p = products.find((x) => x._id.equals(r.productId));
            return (
              <li key={String(r._id)} className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Stars value={r.rating} />
                      <b className="min-w-0">{r.name}</b>
                      <span className="text-ink-500">{fmtDate(r.createdAt)}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-ink-700">
                      {p ? (
                        <Link href={`/p/${p.slug}`} className="font-semibold text-burgundy-700 hover:underline">
                          {p.name}
                        </Link>
                      ) : (
                        "Product removed"
                      )}{" "}
                      ·{" "}
                      <Link href={`/admin/orders/${r.orderId}`} className="hover:underline">
                        order
                      </Link>
                    </p>
                    {r.text ? <p className="mt-2 whitespace-pre-line text-[15px] text-ink-900">“{r.text}”</p> : <p className="mt-2 text-sm text-ink-500">Stars only, no text.</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {r.status !== "approved" && (
                      <ActionButton size="sm" action={reviewDecision.bind(null, String(r._id), true, r.createdAt.toISOString())}>
                        Publish
                      </ActionButton>
                    )}
                    {r.status !== "rejected" && (
                      <ActionButton size="sm" variant="secondary" action={reviewDecision.bind(null, String(r._id), false, r.createdAt.toISOString())}>
                        {r.status === "approved" ? "Unpublish" : "Reject"}
                      </ActionButton>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <More shown={list.length} total={counts.find((c) => c._id === tab)?.n ?? 0} query={sp} page={PAGE} />
    </div>
  );
}
