"use client";
import { useState } from "react";
import type { AdminResult } from "@/app/actions/admin";
import { ActionForm, InviteLink } from "./admin-ui";
import { Button, Card, Field, Input, Choice } from "./ui";

export function BatchCreator({ action, orders, partners }: { action: (fd: FormData) => Promise<AdminResult>; orders: { id: string; label: string }[]; partners: { id: string; name: string }[] }) {
  const [type, setType] = useState<"permanent" | "temporary">(partners.length ? "permanent" : "temporary");
  const [invite, setInvite] = useState<Record<string, string> | null>(null);
  return (
    <div className="space-y-3">
      <ActionForm draft="batch" action={action} onDone={(r) => setInvite((r.ok && r.data?.link && r.data) || null)} className="grid grid-cols-1 gap-3">
        <fieldset className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-cream-200 p-2">
          <legend className="px-1 text-sm font-semibold">Orders ready for dispatch</legend>
          {orders.length ? (
            orders.map((o) => (
              <label key={o.id} className="flex min-h-11 items-center gap-3 rounded-lg px-1 py-1 text-sm hover:bg-cream-50 md:min-h-8">
                <input type="checkbox" name="orderIds" value={o.id} className="size-4 shrink-0 accent-burgundy-600" /> <span className="min-w-0">{o.label}</span>
              </label>
            ))
          ) : (
            <p className="p-2 text-sm text-ink-500">No unassigned orders are ready.</p>
          )}
        </fieldset>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Partner type">
          {(["permanent", "temporary"] as const).map((t) => (
            <label key={t} className={`flex cursor-pointer items-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-semibold ${type === t ? "border-burgundy-600 bg-burgundy-50" : "border-cream-300 bg-white"}`}>
              <input type="radio" name="partnerType" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
              {t === "permanent" ? "Our staff" : "Temporary / third party"}
            </label>
          ))}
        </div>
        {type === "permanent" ? (
          <Choice label="Partner" name="partnerId" required options={partners.map((p) => [p.id, p.name] as const)} />
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Field label="Name">
              <Input name="tempName" required />
            </Field>
            <Field label="Mobile (10 digits)">
              <Input name="tempPhone" type="tel" inputMode="numeric" maxLength={16} required />
            </Field>
            <Field label="Access for (hours)" hint="The link works this long, or until everything is delivered.">
              <Input name="accessHours" type="number" min={1} max={24} defaultValue={8} />
            </Field>
          </div>
        )}
        <Button disabled={!orders.length} className="justify-self-start">Create batch</Button>
      </ActionForm>
      {invite && (
        <Card className="space-y-2 border border-cream-300 p-3">
          <h3 className="font-semibold">Send the delivery link</h3>
          <InviteLink link={invite.link} name={invite.name} phone={invite.phone} until={invite.until} />
        </Card>
      )}
    </div>
  );
}
