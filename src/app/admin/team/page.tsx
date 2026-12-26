import Link from "next/link";
import { ObjectId } from "mongodb";
import { addTeamMemberA, setDisabledA, setTeamRoleA } from "@/app/actions/admin";
import { Sheet } from "@/components/admin-nav";
import { ActionButton, ActionForm, Disclosure } from "@/components/admin-ui";
import { Badge, Button, Card, EmptyState, Field, fmtDate, Input, Notice } from "@/components/ui";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import type { Role } from "@/lib/types";
import { escapeRegex } from "@/server/core";
import { ROLE_NAME } from "@/server/team";

export const metadata = { title: "Team" };

const LABEL: Record<Role, string> = { delivery: "Delivery partner", admin: "Admin", customer: "Customer" };
const CAN: Record<Role, string> = {
  delivery: "Sees only the orders given to them, records the cash they collect and hands it over to the shop.",
  admin: "Everything here: orders, prices, payments, your UPI ID, customer details and the team.",
  customer: "Shops only. Takes their team access away.",
};

/** Every role explained, the one with the least power picked. */
function RolePicker({ roles }: { roles: Role[] }) {
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">Role</legend>
      {roles.map((r, i) => (
        <label key={r} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-cream-300 bg-white p-3 text-sm has-checked:border-burgundy-600 has-checked:bg-burgundy-50">
          <input type="radio" name="role" value={r} defaultChecked={i === 0} required className="mt-0.5 size-4 accent-burgundy-600" />
          <span>
            <b className="block">{LABEL[r]}</b>
            <span className="text-ink-500">{CAN[r]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export default async function Team({ searchParams }: PageProps<"/admin/team">) {
  const me = await requireAdmin();
  const params = await searchParams;
  const q = String(params.q ?? "").trim().slice(0, 40);
  const doneId = String(params.done ?? "");
  const rx = q ? new RegExp(escapeRegex(q), "i") : null;
  const match = rx ? { $or: [{ name: rx }, { phoneNumber: rx }] } : {};
  const [team, people, done] = await Promise.all([
    C.users.find({ $or: [{ role: "admin" }, { role: "delivery", partnerType: { $ne: "temporary" } }] }).sort({ role: 1, createdAt: 1 }).toArray(),
    // people who already have an account and no team role yet; the newest until you search
    C.users.find({ role: "customer", disabled: { $ne: true }, ...match }).sort({ createdAt: -1 }).limit(q ? 25 : 8).toArray(),
    ObjectId.isValid(doneId) ? C.users.findOne({ _id: new ObjectId(doneId) }, { projection: { name: 1, role: 1 } }) : null,
  ]);
  const already = rx ? team.filter((u) => rx.test(u.name) || rx.test(u.phoneNumber ?? "")) : [];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Team</h1>
        <p className="text-sm text-ink-500">Who runs the shop and who delivers. Every admin can do everything here, including changing the team, so add only people you trust.</p>
      </div>
      {done && (
        <Notice tone="good">
          {done.name} is now {ROLE_NAME[done.role]}. They sign in again with their usual password.
        </Notice>
      )}
      <Card className="p-4">
        <ul className="divide-y divide-cream-200">
          {team.map((u) => {
            const id = String(u._id);
            return (
              <li key={id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {u.name} <Badge tone={u.role === "admin" ? "info" : "neutral"}>{LABEL[u.role]}</Badge> {id === me.id && <Badge>You</Badge>} {u.disabled && <Badge tone="bad">Paused</Badge>}
                    </p>
                    <p className="text-sm text-ink-500">
                      {u.phoneNumber} · joined {fmtDate(u.createdAt, false)}
                    </p>
                  </div>
                  {u.role === "delivery" && (
                    <Link href={`/admin/delivery/partners/${id}`} className="text-sm font-semibold text-burgundy-700 underline">
                      Cash and deliveries
                    </Link>
                  )}
                </div>
                {id === me.id ? (
                  <p className="text-xs text-ink-500">Another admin changes your role, so the shop is never left without one.</p>
                ) : (
                  <div className="flex flex-wrap items-start gap-2">
                    <Disclosure label="Change role">
                      <ActionForm action={setTeamRoleA.bind(null, id)} confirm={{ title: `Change what ${u.name} can do?`, body: "They are signed out and sign in again.", yes: "Change role" }} className="grid gap-3">
                        <RolePicker roles={(["delivery", "admin", "customer"] as const).filter((r) => r !== u.role)} />
                        <Button size="sm" className="justify-self-start">Save role</Button>
                      </ActionForm>
                    </Disclosure>
                    <ActionButton size="sm" variant="ghost" action={setDisabledA.bind(null, id, !u.disabled)} confirm={u.disabled ? undefined : { title: `Stop ${u.name} from signing in?`, body: "They are signed out now. Deliveries they haven’t started go back to the dispatch queue.", yes: "Pause sign-in", danger: true }}>
                      {u.disabled ? "Let them sign in again" : "Pause sign-in"}
                    </ActionButton>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="space-y-3 p-4" id="add">
        <div>
          <h2 className="font-semibold">Add to the team</h2>
          <p className="text-sm text-ink-500">Pick someone who already has an account with the shop. They keep their account and password.</p>
        </div>
        <form className="flex gap-2" role="search" action="/admin/team#add">
          <Input name="q" type="search" defaultValue={q} placeholder="Name or phone" aria-label="Find an account" />
          <Button variant="secondary">Find</Button>
        </form>
        {already.length > 0 && <Notice>Already on the team: {already.map((u) => `${u.name} (${LABEL[u.role].toLowerCase()})`).join(", ")}.</Notice>}
        {people.length ? (
          <ul className="divide-y divide-cream-200" aria-label="Accounts without a team role">
            {people.map((u) => (
              <li key={String(u._id)} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 text-sm">
                  <b className="block truncate">{u.name}</b>
                  <span className="text-ink-500">{u.phoneNumber}</span>
                </span>
                <Sheet title={`Add ${u.name} as`} button={<>Add<span className="sr-only"> {u.name} to the team</span></>} buttonClass="h-11 shrink-0 cursor-pointer rounded-xl border border-burgundy-600/30 px-4 text-sm font-semibold text-burgundy-700 hover:bg-burgundy-50">
                  <ActionForm action={setTeamRoleA.bind(null, String(u._id))} className="grid gap-3">
                    <p className="text-sm text-ink-500">{u.phoneNumber}</p>
                    <RolePicker roles={["delivery", "admin"]} />
                    <Button block>Add to team</Button>
                  </ActionForm>
                </Sheet>
              </li>
            ))}
          </ul>
        ) : (
          !already.length && <EmptyState title={q ? "Nobody matches" : "No other accounts yet"} body="If they have never signed up, create an account below." />
        )}
        {!q && people.length > 0 && <p className="text-xs text-ink-500">Newest accounts. Search to find anyone else.</p>}
      </Card>

      <details className="rounded-[var(--radius-card)] bg-white p-4 shadow-[var(--shadow-card)]">
        <summary className="cursor-pointer font-semibold">Not in the list? Create a new account</summary>
        <ActionForm draft="team" action={addTeamMemberA} resetOnSuccess confirm={{ title: "Give this mobile number the role you picked?", yes: "Add to team" }} className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <RolePicker roles={["delivery", "admin"]} />
          </div>
          <Field label="Name" className="sm:col-span-2">
            <Input name="name" required maxLength={80} autoComplete="off" />
          </Field>
          <Field label="Mobile number">
            <Input name="phone" type="tel" inputMode="numeric" required maxLength={14} autoComplete="off" />
          </Field>
          <Field label="Mobile number again">
            <Input name="phone2" type="tel" inputMode="numeric" required maxLength={14} autoComplete="off" />
          </Field>
          <Field label="Temporary password (optional)" hint="At least 8 characters, 12 for an admin. Left blank, they set their own with “Forgot password”." className="sm:col-span-2">
            <Input name="password" maxLength={128} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </Field>
          <Button className="sm:col-span-2 sm:justify-self-start">Create account</Button>
        </ActionForm>
      </details>
    </div>
  );
}
