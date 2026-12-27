import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { setDisabledA } from "@/app/actions/admin";
import { listSize, More } from "@/components/admin-list";
import { ActionButton } from "@/components/admin-ui";
import { StatusBadges } from "@/components/order-bits";
import { Avatar, Badge, Card, fmtDate, fmtPhone, Icon } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/server/core";

export const metadata = { title: "Customer" };

const PAGE = 20;
const contact = "flex min-h-12 items-center justify-center gap-2 rounded-xl bg-cream-100 font-semibold hover:bg-cream-200";

export default async function Customer({ params, searchParams }: PageProps<"/admin/customers/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const u = ObjectId.isValid(id) ? await C.users.findOne({ _id: new ObjectId(id) }) : null;
  if (!u) notFound();
  const sp = await searchParams;
  // viewing personal data is itself recorded, once per visit and not again for "Show more"
  if (!sp.n) await audit({ id: admin.id, role: "admin", name: admin.name }, "customer.view", "user", id);
  const [orders, addresses, tickets, byStatus] = await Promise.all([
    C.orders.find({ userId: id }).sort({ createdAt: -1 }).limit(listSize(sp, PAGE)).toArray(),
    C.addresses.find({ userId: id }).sort({ isDefault: -1, createdAt: -1 }).toArray(),
    C.support.find({ userId: id }).sort({ createdAt: -1 }).toArray(),
    C.orders.aggregate<{ _id: string; n: number; paise: number }>([{ $match: { userId: id } }, { $group: { _id: "$status", n: { $sum: 1 }, paise: { $sum: { $subtract: ["$pricing.totalPaise", "$refundedPaise"] } } } }]).toArray(),
  ]);
  const of = (status: string) => byStatus.find((s) => s._id === status);
  const orderCount = byStatus.reduce((n, s) => n + s.n, 0);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/admin/customers" className="mb-0 flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700">
        ← Customers
      </Link>
      <Card className="space-y-4 p-4">
        <div className="flex items-center gap-4">
          <Avatar name={u.name} className="size-16 text-3xl" />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-xl font-semibold leading-tight tracking-tight text-ink-900">{u.name}</h1>
            <p className="mt-0.5 text-[15px] text-ink-700">{fmtPhone(u.phoneNumber)}</p>
            <p className="text-sm text-ink-500">Customer since {fmtDate(u.createdAt, false)}</p>
            {(u.role !== "customer" || u.disabled) && (
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                {u.role !== "customer" && (
                  <Link href="/admin/team">
                    <Badge tone="info">{u.role === "admin" ? "Admin" : "Delivery partner"}</Badge>
                  </Link>
                )}
                {u.disabled && <Badge tone="bad">Account disabled</Badge>}
              </p>
            )}
          </div>
        </div>
        {u.phoneNumber && (
          <div className="grid grid-cols-2 gap-3">
            <a href={`tel:${u.phoneNumber}`} className={contact}>
              <Icon name="phone" className="size-5 text-burgundy-600" /> Call
            </a>
            <a href={`https://wa.me/${u.phoneNumber.replace(/\D/g, "")}`} target="_blank" rel="noopener" className={contact}>
              <Icon name="whatsapp" className="size-5 text-leaf-600" /> WhatsApp
            </a>
          </div>
        )}
        <dl className="grid grid-cols-3 divide-x divide-cream-200 border-t border-cream-200 pt-4 text-center">
          {[
            ["Orders", orderCount],
            ["Cancelled", of("cancelled")?.n ?? 0],
            ["Spent", rupees(of("delivered")?.paise ?? 0)],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse px-1">
              <dt className="text-xs text-ink-500">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-center text-xs text-ink-500">Spent counts delivered orders, minus refunds.</p>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold">Orders</h2>
        {orders.length ? (
          <ul className="divide-y divide-cream-200">
            {plain(orders).map((o) => (
              <li key={o._id}>
                <Link href={`/admin/orders/${o._id}`} className="block space-y-1.5 py-3 hover:bg-cream-50">
                  <span className="flex justify-between gap-3 font-semibold">
                    <span className="text-burgundy-700">#{o.number}</span>
                    <span className="tabular-nums">{rupees(o.pricing.totalPaise)}</span>
                  </span>
                  <span className="block text-sm text-ink-500">{fmtDate(o.createdAt)}</span>
                  <StatusBadges o={o} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-ink-500">Nothing ordered yet.</p>
        )}
        <More shown={orders.length} total={orderCount} query={sp} page={PAGE} />
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold">Saved addresses</h2>
        {addresses.length ? (
          <ul className="divide-y divide-cream-200 text-sm">
            {addresses.map((a) => (
              <li key={String(a._id)} className="flex gap-3 py-3">
                <Icon name="pin" className="mt-0.5 size-5 shrink-0 text-leaf-600" />
                <span className="min-w-0 break-words">
                  <b className="block">{a.label}</b>
                  <span className="text-ink-700">
                    {a.flat}, {a.building}, {a.street}
                    {a.landmark ? `, near ${a.landmark}` : ""}, {a.city} {a.pincode}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-ink-500">No address saved.</p>
        )}
      </Card>

      {tickets.length > 0 && (
        <Card className="p-4">
          <h2 className="font-semibold">Help requests</h2>
          <ul className="divide-y divide-cream-200 text-sm">
            {tickets.map((t) => (
              <li key={t.ticket}>
                <Link href="/admin/support" className="block space-y-1 py-3 hover:bg-cream-50">
                  <span className="flex items-center justify-between gap-3">
                    <b>{t.ticket}</b>
                    <Badge tone={t.status === "open" ? "warn" : "good"}>{t.status === "open" ? "Open" : "Resolved"}</Badge>
                  </span>
                  <span className="block text-ink-500">
                    {t.topic.replace(/_/g, " ")} · {fmtDate(t.createdAt)}
                  </span>
                  <span className="block break-words text-ink-700">{t.message}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {id !== admin.id && (
        <Card className="space-y-3 p-4 text-sm">
          <p className="text-ink-700">{u.disabled ? "This person can’t sign in or order." : "Disabling signs them out and stops them signing in. Their orders stay here."}</p>
          <ActionButton variant="secondary" className={u.disabled ? undefined : "text-danger-600"} action={setDisabledA.bind(null, id, !u.disabled)} confirm={u.disabled ? undefined : { title: "Disable this account?", body: "They will be signed out.", yes: "Disable account", danger: true }}>
            {u.disabled ? "Enable account" : "Disable account"}
          </ActionButton>
        </Card>
      )}
    </div>
  );
}
