import type { Metadata } from "next";
import { Suspense } from "react";
import { SupportForm } from "@/components/order-customer";
import { Badge, Card, fmtDate, Icon, PageLoading } from "@/components/ui";
import { C } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/server/storefront";

export const metadata: Metadata = { title: "Help & privacy requests", robots: { index: false } };

const contact = "flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-white px-3 font-semibold shadow-[var(--shadow-card)]";

export default async function HelpPage() {
  const s = await getSettings();
  return (
    <>
      {/* the privacy policy sends people here by this name */}
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">Help & privacy requests</h1>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <a href={`https://wa.me/${s.whatsapp}`} target="_blank" rel="noopener" className={contact}>
          <Icon name="whatsapp" className="size-5 text-leaf-600" /> WhatsApp
        </a>
        <a href={`tel:${s.phone.replace(/\s/g, "")}`} className={contact}>
          <Icon name="phone" className="size-5 text-burgundy-600" /> Call us
        </a>
      </div>
      <Suspense fallback={<PageLoading />}>
        <Requests />
      </Suspense>
    </>
  );
}

async function Requests() {
  const user = await requireUser("/account/help");
  const tickets = await C.support.find({ userId: user.id }).sort({ createdAt: -1 }).toArray();
  return (
    <div className="space-y-4">
      {tickets.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Your requests</h2>
          <ul className="space-y-2 text-sm">
            {tickets.map((t) => (
              <li key={t.ticket} className="rounded-xl bg-cream-100 px-3 py-2">
                <p className="flex justify-between gap-2">
                  <b>
                    {t.ticket}
                    {t.orderNumber ? ` · #${t.orderNumber}` : ""}
                  </b>
                  <Badge tone={t.status === "open" ? "warn" : "good"}>{t.status === "open" ? "Open" : "Resolved"}</Badge>
                </p>
                <p className="text-xs text-ink-500">{fmtDate(t.createdAt)}</p>
                <p className="text-ink-700">{t.message}</p>
                {t.resolution && <p className="mt-1 text-leaf-700">Shop: {t.resolution}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Send a request</h2>
        <SupportForm
          topics={[
            ["other", "General question or complaint"],
            ["payment", "Payment or refund question"],
            ["account_deletion", "My personal data: see it, correct it or delete it"],
          ]}
        />
      </Card>
    </div>
  );
}
