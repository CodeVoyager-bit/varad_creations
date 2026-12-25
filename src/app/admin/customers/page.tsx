import Link from "next/link";
import type { Filter } from "mongodb";
import { listSize, More } from "@/components/admin-list";
import { LiveSearch } from "@/components/live-search";
import { Badge, EmptyState, fmtDate } from "@/components/ui";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import type { AuthUserDoc } from "@/lib/db";
import { escapeRegex } from "@/server/core";

export const metadata = { title: "Customers" };

const PAGE = 50;

export default async function Customers({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 40);
  const rx = q ? new RegExp(escapeRegex(q), "i") : null;
  // admins and delivery partners shop here too; only one-day partners, who never signed up, are left out
  const filter: Filter<AuthUserDoc> = { role: { $in: ["customer", "admin", "delivery"] }, partnerType: { $ne: "temporary" }, ...(rx ? { $or: [{ name: rx }, { phoneNumber: rx }] } : {}) };
  const [users, total] = await Promise.all([C.users.find(filter).sort({ createdAt: -1 }).limit(listSize(sp, PAGE)).toArray(), C.users.countDocuments(filter)]);
  const counts = await C.orders.aggregate<{ _id: string; n: number }>([{ $match: { userId: { $in: users.map((u) => String(u._id)) } } }, { $group: { _id: "$userId", n: { $sum: 1 } } }]).toArray();
  return (
    <div className="space-y-4">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">
        Customers <span className="text-base font-normal text-ink-500">{total.toLocaleString("en-IN")}</span>
      </h1>
      <LiveSearch placeholder="Name or phone" label="Search customers" />
      {!users.length && <EmptyState title="Nobody matches" body="Try part of the name or phone number." />}
      <ul className="divide-y divide-cream-100 rounded-2xl bg-white shadow-[var(--shadow-card)]">
        {users.map((u) => (
          <li key={String(u._id)}>
            <Link href={`/admin/customers/${u._id}`} className="flex justify-between p-3 text-sm hover:bg-cream-50">
              <span>
                <b>{u.name}</b> · {u.phoneNumber}
                {u.role !== "customer" && <Badge tone="info" className="ml-2">{u.role === "admin" ? "Admin" : "Delivery partner"}</Badge>}
                {u.disabled && <span className="ml-2 text-danger-600">disabled</span>}
              </span>
              <span className="text-ink-500">
                {counts.find((c) => c._id === String(u._id))?.n ?? 0} orders · joined {fmtDate(u.createdAt, false)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <More shown={users.length} total={total} query={sp} page={PAGE} />
    </div>
  );
}
