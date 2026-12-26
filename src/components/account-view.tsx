"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteAddress, deleteMyAccount, updateProfile } from "@/app/actions/customer";
import { authClient } from "@/lib/auth-client";
import { useDraft, useJustTyped } from "@/lib/draft";
import { leave } from "./account-nav";
import { AddressForm, type SavedAddress } from "./address-form";
import { ask } from "./confirm-box";
import { Button, Card, Field, Icon, Input, Notice, offline } from "./ui";

type Msg = { tone: "good" | "bad"; text: string } | null;

export function NameForm({ user }: { user: { name: string; phone: string } }) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const nameDraft = useDraft("name", name, setName, user.name);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Your details</h2>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await updateProfile(name).catch(offline);
            setMsg(r.ok ? { tone: "good", text: "Name updated." } : { tone: "bad", text: r.error });
            if (!r.ok) return;
            nameDraft.done();
            authClient.$store.notify("$sessionSignal");
            router.refresh();
          });
        }}
      >
        <Field label="Name" className="flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" required />
        </Field>
        <Button variant="secondary" disabled={pending || name === user.name}>
          Save
        </Button>
      </form>
      <p className="text-sm text-ink-500">Mobile: {user.phone}</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </Card>
  );
}

export function PasswordForm() {
  const [pw, setPw] = useState({ current: "", next: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Change password</h2>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          start(async () => {
            const r = await authClient.changePassword({ currentPassword: pw.current, newPassword: pw.next, revokeOtherSessions: true }).catch(offline);
            setMsg(r.error ? { tone: "bad", text: typeof r.error === "string" ? r.error : "Current password is incorrect, or the new one is too short." } : { tone: "good", text: "Password changed. Other devices were signed out." });
            if (r.error) return;
            form.reset(); // or the emptied boxes turn red
            setPw({ current: "", next: "" });
          });
        }}
      >
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          <Input type="password" autoComplete="new-password" minLength={8} required value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
        </Field>
        {msg && <Notice tone={msg.tone} className="sm:col-span-2">{msg.text}</Notice>}
        <Button variant="secondary" disabled={pending} className="sm:col-span-2 sm:justify-self-start">
          Update password
        </Button>
      </form>
    </Card>
  );
}

const PLACE = { Home: "home", Work: "store" } as const;

export function AddressBook({ user, addresses }: { user: { name: string; phone: string }; addresses: SavedAddress[] }) {
  const router = useRouter();
  const [opened, setEditing] = useState<SavedAddress | "new" | null>();
  const typed = useJustTyped(["address:new", ...addresses.map((a) => `address:${a.id}`)]);
  if (typed && opened === undefined) setEditing(addresses.find((a) => typed === `address:${a.id}`) ?? "new");
  const editing = opened ?? null;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  if (editing)
    return (
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">{editing === "new" ? "New address" : `Edit “${editing.label}”`}</h2>
        <AddressForm
          initial={editing === "new" ? undefined : editing}
          defaultName={user.name}
          defaultPhone={user.phone}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      </Card>
    );
  return (
    <div className="space-y-3">
      {error && <Notice tone="bad">{error}</Notice>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {addresses.map((a) => {
          const where = `${a.flat}, ${a.building}, ${a.street}, ${a.city} ${a.pincode}`;
          return (
            <li key={a.id} className="flex gap-3 rounded-2xl bg-white p-4 text-sm shadow-[var(--shadow-card)]">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-leaf-50 text-leaf-600">
                <Icon name={PLACE[a.label as keyof typeof PLACE] ?? "pin"} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="text-base font-semibold">{a.label}</p>
                <p className="break-words text-ink-700">{where}</p>
                <p className="mb-1 text-ink-500">
                  {a.name}, {a.phone}
                </p>
                <div className="-mb-2 -ml-3.5 mt-auto flex md:-ml-3">
                  <Button size="sm" variant="ghost" aria-label={`Edit ${a.label}: ${where}`} onClick={() => setEditing(a)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger-600"
                    aria-label={`Delete ${a.label}: ${where}`}
                    disabled={pending}
                    onClick={async () => {
                      if (!(await ask({ title: `Delete the address “${a.label}”?`, body: where, yes: "Delete", danger: true }))) return;
                      start(async () => {
                        const r = await deleteAddress(a.id).catch(offline);
                        setError(r.ok ? "" : r.error);
                        if (r.ok) router.refresh();
                      });
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={() => setEditing("new")} className="flex h-full min-h-20 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-cream-300 p-4 font-semibold text-burgundy-700 hover:border-burgundy-600/40 hover:bg-white">
            <Icon name="plus" /> {addresses.length ? "Add another address" : "Add your address"}
          </button>
        </li>
      </ul>
    </div>
  );
}

export function DeleteAccount() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <details className="rounded-2xl bg-white p-4 text-sm shadow-[var(--shadow-card)]">
      <summary className="cursor-pointer font-semibold text-danger-600">Delete my account</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!(await ask({ title: "Delete your account for good?", body: "This can’t be undone.", yes: "Delete account", no: "Keep account", danger: true }))) return;
          start(async () => {
            const r = await deleteMyAccount(password).catch(offline);
            if (!r.ok) return setError(r.error);
            await leave();
          });
        }}
      >
        <p className="text-ink-700">
          This removes your sign-in, saved addresses, notifications and general requests straight away. Your reviews stay without your name. We keep past orders and bills, because the law asks shops to. You can register again with the same number later.
        </p>
        <Field label="Your password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Notice tone="bad">{error}</Notice>}
        <Button variant="danger" disabled={pending}>
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
      </form>
    </details>
  );
}
