"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteAddress, deleteMyAccount, updateProfile } from "@/app/actions/customer";
import { authClient, signOut } from "@/lib/auth-client";
import { useDraft, useJustTyped } from "@/lib/draft";
import { AddressForm, type SavedAddress } from "./address-form";
import { ask } from "./confirm-box";
import { SupportForm } from "./order-customer";
import { PushSwitch } from "./push-switch";
import { Button, Card, Field, Input, Notice, offline } from "./ui";

/** Next keeps recent pages mounted, so leaving an account needs a full load or its details stay for the next person. */
async function leave() {
  await signOut();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

export function AccountView({ user, addresses, pushKey }: { user: { name: string; phone: string; customer: boolean }; addresses: SavedAddress[]; pushKey: string | null }) {
  const router = useRouter();
  const [opened, setEditing] = useState<SavedAddress | "new" | null>();
  const typed = useJustTyped(["address:new", ...addresses.map((a) => `address:${a.id}`)]);
  if (typed && opened === undefined) setEditing(addresses.find((a) => typed === `address:${a.id}`) ?? "new");
  const editing = opened ?? null;
  const [addressError, setAddressError] = useState("");
  const [name, setName] = useState(user.name);
  const nameDraft = useDraft("name", name, setName, user.name);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwMsg, setPwMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Profile</h2>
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
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </Field>
          <Button variant="secondary" disabled={pending || name === user.name}>
            Save
          </Button>
        </form>
        <p className="text-sm text-ink-500">Mobile: {user.phone}</p>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Saved addresses</h2>
          {!editing && (
            <Button size="sm" variant="ghost" onClick={() => setEditing("new")}>
              + Add
            </Button>
          )}
        </div>
        {editing ? (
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
        ) : addresses.length ? (
          <ul className="space-y-2">
            {addresses.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 rounded-xl border border-cream-200 p-3 text-sm">
                <span>
                  <b>{a.label}</b> · {a.name}, {a.phone}
                  <span className="block text-ink-700">
                    {a.flat}, {a.building}, {a.street}, {a.city} {a.pincode}
                  </span>
                </span>
                <span className="flex shrink-0 gap-2">
                  <button className="font-semibold text-burgundy-700" onClick={() => setEditing(a)}>
                    Edit
                  </button>
                  <button
                    className="font-semibold text-danger-600"
                    onClick={async () => {
                      if (!(await ask({ title: `Delete the address “${a.label}”?`, body: `${a.flat}, ${a.building}, ${a.street}, ${a.city} ${a.pincode}`, yes: "Delete", danger: true }))) return;
                      start(async () => {
                        const r = await deleteAddress(a.id).catch(offline);
                        setAddressError(r.ok ? "" : r.error);
                        if (r.ok) router.refresh();
                      });
                    }}
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">No saved addresses yet.</p>
        )}
        {addressError && <Notice tone="bad">{addressError}</Notice>}
      </Card>

      {pushKey && <PushSwitch pushKey={pushKey} />}

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Change password</h2>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await authClient.changePassword({ currentPassword: pw.current, newPassword: pw.next, revokeOtherSessions: true }).catch(offline);
              setPwMsg(r.error ? { tone: "bad", text: typeof r.error === "string" ? r.error : "Current password is incorrect, or the new one is too short." } : { tone: "good", text: "Password changed. Other devices were signed out." });
              if (!r.error) setPw({ current: "", next: "" });
            });
          }}
        >
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          </Field>
          <Field label="New password" hint="At least 8 characters.">
            <Input type="password" autoComplete="new-password" minLength={8} required value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          </Field>
          {pwMsg && <Notice tone={pwMsg.tone} className="sm:col-span-2">{pwMsg.text}</Notice>}
          <Button variant="secondary" disabled={pending} className="sm:col-span-2 sm:justify-self-start">
            Update password
          </Button>
        </form>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Help & privacy requests</h2>
        <SupportForm
          topics={[
            ["other", "General question or complaint"],
            ["payment", "Payment or refund question"],
            ["account_deletion", "My personal data: see it, correct it or delete it"],
          ]}
        />
      </Card>

      <Button
        variant="ghost"
        onClick={() => start(leave)}
      >
        Sign out
      </Button>
      {user.customer && <DeleteAccount />}
    </div>
  );
}

function DeleteAccount() {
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
