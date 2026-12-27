"use client";
import { useState } from "react";
import { useDraft } from "@/lib/draft";
import { PhoneInput } from "./auth-forms";
import { Button, Card, Field, Input, Notice, offline } from "./ui";

/**
 * A temporary partner's link. It can be sent on, so whoever opens it says who they are: the partner's own
 * number opens the deliveries, another one takes them over under that person's name (see openInvite).
 * The token sits in the URL fragment, which browsers never send to servers or put in logs.
 */
export function InviteRedeem() {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  /** first name of who has the delivery, once a different number was typed */
  const [partner, setPartner] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const phoneDraft = useDraft("join-phone", phone, setPhone, "", 60);
  const nameDraft = useDraft("join-name", name, setName, "", 60);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const token = window.location.hash.slice(1);
    if (!token) return setError("Open the link exactly as the shop sent it.");
    setError("");
    setBusy(true);
    const r = await fetch("/api/auth/delivery-invite/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, phone, ...(partner ? { name } : {}) }), credentials: "include" })
      .then(async (res) => ({ ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as { ask?: string; partner?: string; message?: string } }))
      .catch(offline);
    if (r.ok && !r.body.ask) {
      phoneDraft.done();
      nameDraft.done();
      return window.location.replace("/delivery"); // a full load, and the link leaves the address bar
    }
    setBusy(false);
    if (r.ok) return setPartner(r.body.partner ?? "someone else");
    setError("error" in r ? r.error : r.status === 429 ? "Too many tries. Wait a minute, then try again." : (r.body.message ?? "Something went wrong. Please try again."));
  }

  return (
    <div className="space-y-4 pt-6">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">Varad Creations deliveries</h1>
      <Card className="p-4">
        <form method="post" onSubmit={submit} className="space-y-4">
          <p className="text-ink-700">Type your own mobile number. The parcels and the cash you collect are noted under it.</p>
          <PhoneInput
            value={phone}
            onChange={(v) => {
              setPhone(v);
              setPartner("");
              setError("");
            }}
          />
          {partner && (
            <div role="status" className="space-y-3 rounded-xl bg-saffron-50 p-3">
              <p className="text-ink-900">
                <b>This delivery is in {partner}’s name.</b> Are you delivering it instead? Add your name to take it over. {partner} will no longer be able to open it.
              </p>
              <Field label="Your name">
                <Input name="name" autoComplete="name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
          )}
          {error && <Notice tone="bad">{error}</Notice>}
          <Button block size="lg" disabled={busy}>
            {busy ? "Please wait…" : partner ? "Yes, I’m delivering it" : "Open my deliveries"}
          </Button>
        </form>
      </Card>
      <p className="text-center text-sm text-ink-500">
        Already opened it on this phone?{" "}
        <a href="/delivery" className="inline-flex min-h-11 items-center font-semibold text-burgundy-700 underline">
          Go to my deliveries
        </a>
      </p>
    </div>
  );
}
