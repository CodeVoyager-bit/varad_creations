import Link from "next/link";
import { listSize, More } from "@/components/admin-list";
import { LiveSearch } from "@/components/live-search";
import { cx, EmptyState, fmtDate } from "@/components/ui";
import { requireAdmin } from "@/lib/session";
import { AUDIT_GROUPS, auditTrail } from "@/server/audit-trail";

export const metadata = { title: "Activity log" };

const PAGE = 50;
const To = ({ name, href }: { name: string; href?: string }) =>
  href ? (
    <Link href={href} className="font-semibold text-burgundy-700 hover:underline">
      {name}
    </Link>
  ) : (
    <b>{name}</b>
  );

export default async function Audit({ searchParams }: PageProps<"/admin/audit">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 60);
  const group = AUDIT_GROUPS.find(([k]) => k === sp.group)?.[0] ?? "all";
  const { rows, total } = await auditTrail({ group, q, limit: listSize(sp, PAGE) });
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Activity log</h1>
        <p className="text-sm text-ink-500">Who did what, newest first. Nothing here can be changed or deleted.</p>
      </div>
      <LiveSearch placeholder="Person, order number, product, or what happened" label="Search the activity log" keep={{ group }} />
      <nav aria-label="Filter the activity log" className="scrollbar-none flex gap-1 overflow-x-auto">
        {AUDIT_GROUPS.map(([k, l]) => (
          <Link key={k} href={`/admin/audit?group=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={group === k ? "page" : undefined} className={cx("shrink-0 rounded-full px-3.5 py-2.5 text-sm font-semibold md:py-1.5", group === k ? "bg-burgundy-600 text-white" : "bg-white text-ink-700")}>
            {l}
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <ul className="divide-y divide-cream-100 rounded-2xl bg-white text-sm shadow-[var(--shadow-card)]">
          {rows.map((r) => (
            <li key={r.id} className="space-y-1 p-3 [overflow-wrap:anywhere]">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>
                  <b className="text-ink-900">{r.what}</b>
                  {r.on.slice(0, 12).map((o, i) => (
                    <span key={i}>
                      {i ? ", " : " · "}
                      <To {...o} />
                    </span>
                  ))}
                  {r.on.length > 12 && ` and ${r.on.length - 12} more`}
                </span>
                <span className="text-xs text-ink-500">{fmtDate(r.at)}</span>
              </p>
              {r.note && <p className="text-ink-700">{r.note}</p>}
              <p className="text-xs text-ink-500">
                By <To {...r.who} />
              </p>
              {(r.changes.length > 0 || r.lines.length > 0) && (
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-burgundy-700 md:min-h-8">{r.lines.length ? `See all ${r.lines.length}` : `See what changed (${r.changes.length})`}</summary>
                  <ul className="space-y-1 rounded-xl bg-cream-100 p-3">
                    {r.changes.map((c, i) => (
                      <li key={i}>
                        <b>{c.label}</b>: {c.from && <><s className="text-ink-500">{c.from}</s> → </>}
                        {c.to}
                      </li>
                    ))}
                    {r.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Nothing here" body={q ? "Try another word, a name or an order number." : undefined} />
      )}
      <More shown={rows.length} total={total} query={sp} page={PAGE} />
    </div>
  );
}
