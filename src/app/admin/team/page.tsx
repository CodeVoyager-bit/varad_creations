import { ActionButton, ActionForm } from "@/components/admin-ui";
import { Badge, Button, Card, Field, fmtDate, Input } from "@/components/ui";
import { addAdminA, removeAdminA } from "@/app/actions/admin";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Admins" };

export default async function Team() {
  const me = await requireAdmin();
  const admins = await C.users.find({ role: "admin" }).sort({ createdAt: 1 }).toArray();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Admins</h1>
        <p className="text-sm text-ink-500">Every admin can do everything here, including adding and removing other admins. Give access only to people you trust with payments and customer details.</p>
      </div>
      <Card className="p-4">
        <ul className="divide-y divide-cream-200">
          {admins.map((a) => (
            <li key={String(a._id)} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {a.name} {String(a._id) === me.id && <Badge tone="info">You</Badge>} {a.disabled && <Badge tone="bad">Disabled</Badge>}
                </p>
                <p className="text-sm text-ink-500">
                  {a.phoneNumber} · added {fmtDate(a.createdAt, false)}
                </p>
              </div>
              {String(a._id) !== me.id && (
                <ActionButton size="sm" variant="secondary" action={removeAdminA.bind(null, String(a._id))} confirm={`Remove admin access for ${a.name}? They are signed out and become an ordinary customer.`}>
                  Remove
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Add an admin</h2>
        <p className="mb-3 text-sm text-ink-500">A new person sets their own password with “Forgot password”, using a code sent to this number.</p>
        <ActionForm action={addAdminA} resetOnSuccess confirm="Give this mobile number full control of the store: prices, payments, your UPI ID and customer details?" className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Name">
              <Input name="name" required maxLength={80} autoComplete="off" />
            </Field>
          </div>
          <Field label="Mobile number">
            <Input name="phone" type="tel" inputMode="numeric" required maxLength={14} autoComplete="off" />
          </Field>
          <Field label="Mobile number again">
            <Input name="phone2" type="tel" inputMode="numeric" required maxLength={14} autoComplete="off" />
          </Field>
          <Button className="sm:col-span-2 sm:justify-self-start">Add admin</Button>
        </ActionForm>
      </Card>
    </div>
  );
}
