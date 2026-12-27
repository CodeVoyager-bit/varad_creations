import Link from "next/link";
import { countHandoverA, resolveDifferenceA } from "@/app/actions/admin";
import { rupees } from "@/lib/money";
import type { CashHandoverDoc, OrderDoc } from "@/lib/types";
import type { partnerHistory, PartnerRecord } from "@/server/partner-cash";
import { ActionForm } from "./admin-ui";
import { Badge, Button, Card, Field, fmtDate, Input } from "./ui";

/** A delivery partner's record, shown to the shop (`admin`) and, without its controls and links, to the partner. */

export const differenceText = (paise: number) => `${rupees(Math.abs(paise))} ${paise < 0 ? "short" : "extra"}`;

export function PartnerStats({ r }: { r: PartnerRecord }) {
  const tiles: [string, number][] = [
    ["Delivered, last 7 days", r.delivered7],
    ["Delivered, last 30 days", r.delivered30],
    ["Couldn’t deliver, last 30 days", r.missed30],
    ["Without the code, last 30 days", r.withoutCode30],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tiles.map(([label, n]) => (
        <div key={label} className="flex flex-col justify-between gap-2 rounded-2xl bg-white p-3 shadow-[var(--shadow-card)]">
          <dt className="text-xs text-ink-500">{label}</dt>
          <dd className="text-2xl font-semibold tabular-nums text-ink-900">{n}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Cash a partner says they handed over: the admin counts it and types what is really there. */
export function CountHandover({ h }: { h: CashHandoverDoc }) {
  return (
    <ActionForm draft={`count:${h._id}`} action={countHandoverA.bind(null, String(h._id))} className="grid grid-cols-1 gap-3 rounded-xl border border-saffron-400/50 bg-saffron-50 p-3">
      <p className="text-sm">
        <b>{h.partnerName}</b> says they handed over <b className="tabular-nums">{rupees(h.amountPaise)}</b> from {h.orderIds.length} {h.orderIds.length === 1 ? "order" : "orders"}
        <span className="block text-xs text-ink-500">{fmtDate(h.createdAt)}</span>
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
        <Field label="Cash you counted (₹)">
          <Input name="received" inputMode="decimal" required defaultValue={(h.amountPaise / 100).toFixed(2)} />
        </Field>
        <Field label="Note (needed if it differs)">
          <Input name="note" maxLength={300} placeholder="e.g. ₹50 short, will bring it tomorrow" />
        </Field>
        <Button variant="success">Received</Button>
      </div>
    </ActionForm>
  );
}

export function Handovers({ list, admin }: { list: CashHandoverDoc[]; admin?: boolean }) {
  if (!list.length) return <p className="text-sm text-ink-500">No handovers yet.</p>;
  return (
    <ul className="divide-y divide-cream-100 text-sm">
      {list.map((h) => (
        <li key={String(h._id)} className="space-y-2 py-2">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0">
              <b className="tabular-nums">{rupees(h.amountPaise)}</b> · {h.orderIds.length} {h.orderIds.length === 1 ? "order" : "orders"}
              <span className="block text-xs text-ink-500">
                Handed over {fmtDate(h.createdAt)}
                {h.confirmedAt && ` · counted by ${h.confirmedByName ?? "the shop"} ${fmtDate(h.confirmedAt)}`}
              </span>
              {h.note && <span className="block text-xs text-ink-700">{h.note}</span>}
              {h.resolution && <span className="block text-xs text-ink-700">Settled: {h.resolution}</span>}
            </span>
            {!h.confirmedAt ? (
              <Badge tone="warn">Waiting to be counted</Badge>
            ) : h.differencePaise ? (
              <Badge tone={h.resolvedAt ? "neutral" : "bad"}>
                {differenceText(h.differencePaise)}
                {h.resolvedAt && ", settled"}
              </Badge>
            ) : (
              <Badge tone="good">All there</Badge>
            )}
          </div>
          {admin && !!h.differencePaise && !h.resolvedAt && (
            <ActionForm draft={`difference:${h._id}`} action={resolveDifferenceA.bind(null, String(h._id))} className="flex flex-wrap gap-2">
              <Input name="resolution" required minLength={5} maxLength={300} aria-label="How the difference was settled" placeholder="How was it settled? e.g. paid the rest in cash" className="min-w-0 flex-1 basis-56" />
              <Button size="sm" variant="secondary">
                Mark settled
              </Button>
            </ActionForm>
          )}
        </li>
      ))}
    </ul>
  );
}

function cashState(o: OrderDoc) {
  if (!o.cod) return "paid online";
  if (o.cod.method === "upi") return `${rupees(o.cod.collectedPaise)} by UPI, ${o.cod.reconciledAt ? "checked" : "not checked yet"}`;
  return `${rupees(o.cod.collectedPaise)} cash, ${o.cod.reconciledAt ? "settled" : o.cod.handoverId ? "handed over, not counted yet" : "still with the partner"}`;
}

export function PartnerDeliveries({ delivered, missed, admin }: Pick<Awaited<ReturnType<typeof partnerHistory>>, "delivered" | "missed"> & { admin?: boolean }) {
  const number = (id: unknown, n: string) =>
    admin ? (
      <Link href={`/admin/orders/${id}`} className="font-semibold text-burgundy-700 hover:underline">
        #{n}
      </Link>
    ) : (
      <b>#{n}</b>
    );
  return (
    <>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Recently delivered</h2>
        {delivered.length ? (
          <ul className="divide-y divide-cream-100 text-sm">
            {delivered.map((o) => (
              <li key={String(o._id)} className="py-2">
                {number(o._id, o.number)} · {fmtDate(o.delivery.deliveredAt)}
                <span className="block text-xs text-ink-500">{cashState(o)}</span>
                {o.delivery.withoutCode && <span className="block text-xs font-medium text-saffron-700">Without the code: {o.delivery.note}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">Nothing delivered yet.</p>
        )}
      </Card>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Couldn’t deliver</h2>
        {missed.length ? (
          <ul className="divide-y divide-cream-100 text-sm">
            {missed.map((m) => (
              <li key={`${m._id}${+m.at}`} className="py-2">
                {number(m._id, m.number)} · {fmtDate(m.at)}
                <span className="block text-xs text-ink-500">
                  {m.reason}
                  {m.note && `: ${m.note}`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">No missed deliveries.</p>
        )}
      </Card>
    </>
  );
}
