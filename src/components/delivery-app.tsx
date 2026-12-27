"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { deliver, failDelivery, handOverCash, sendCodeAgain, startBatch } from "@/app/actions/delivery";
import { useFormDraft } from "@/lib/draft";
import { rupees } from "@/lib/money";
import type { partnerView } from "@/server/delivery";
import type { Jsonify } from "@/lib/db";
import { ask } from "./confirm-box";
import { ImagePicker } from "./image-picker";
import { PackArt } from "./product-card";
import { Badge, Button, cx, Field, Icon, Input, Notice, Textarea, offline, onFormSubmit } from "./ui";

/** `upi`: the shop's QR for exactly this order's cash on delivery, when it takes UPI. */
type Stop = Jsonify<ReturnType<typeof partnerView>> & { upi?: { qr: string; payee: string; vpa: string } };
export interface BatchView {
  id: string;
  code: string;
  status: string;
  stops: Stop[];
}

// "rescheduled" is not done: an order re-batched after a reschedule keeps that status until pickup
const DONE = ["delivered", "delivery_failed", "cancelled"];

function directions(a: Stop["address"]) {
  const dest = a.lat != null ? `${a.lat},${a.lng}` : encodeURIComponent(`${a.flat}, ${a.building}, ${a.street}, ${a.city} ${a.pincode}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
}

function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onCancel={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="grid size-11 cursor-pointer place-items-center rounded-full bg-cream-200" aria-label="Close">
            <Icon name="close" className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** The code went to the customer's phone when the parcels were picked up; this sends the same one again. */
function SendCode({ id, sent, phone }: { id: string; sent: boolean; phone: string }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        className="min-h-11 cursor-pointer text-sm font-semibold text-burgundy-700 underline disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const r = await sendCodeAgain(id).catch(offline);
            setSaid(r.ok ? { ok: true, text: `Sent to the phone ending ${phone.slice(-4)}.` } : { ok: false, text: r.error });
          })
        }
      >
        {pending ? "Sending…" : sent || said?.ok ? "Send the code again" : "Send the code to their phone"}
      </button>
      <p role="status" className={cx("text-sm font-medium", said?.ok ? "text-leaf-700" : "text-danger-600")}>
        {said?.text}
      </p>
    </div>
  );
}

function StopCard({ s, n, sendsCodes }: { s: Stop; n: number; sendsCodes: boolean }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"deliver" | "fail" | null>(null);
  const [err, setErr] = useState("");
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  const [noCode, setNoCode] = useState(false);
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState<number[]>([]);
  const cod = s.amountToCollectPaise > 0;
  const units = s.items.reduce((a, i) => a + i.qty, 0);
  const done = DONE.includes(s.status);
  const amount = rupees(s.amountToCollectPaise);
  const upi = method === "upi" ? s.upi : undefined;
  const { ref: deliverForm, done: delivered } = useFormDraft(`delivered-by-me:${s.id}`);
  const { ref: missedForm, done: missed } = useFormDraft(`missed-by-me:${s.id}`);
  const submit = (sent: () => void, fn: (fd: FormData) => Promise<{ ok: boolean; error?: string }>) =>
    onFormSubmit((fd) =>
      start(async () => {
        setErr("");
        const r = await fn(fd).catch(offline);
        if (!r.ok) return setErr(r.error ?? "Error");
        sent();
        setSheet(null);
        router.refresh();
      }),
    );

  return (
    <li className={cx("rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]", done && "opacity-75")}>
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cream-200 text-sm font-bold text-ink-700">{n}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 font-display text-lg font-semibold">{s.address.name}</p>
            {cod ? (
              <span className="text-right">
                <b className="block text-lg tabular-nums">{rupees(s.amountToCollectPaise)}</b>
                <Badge tone="warn">COD</Badge>
              </span>
            ) : (
              <Badge tone="good">{s.cod ? `Collected · ${s.cod.method}` : "Prepaid"}</Badge>
            )}
          </div>
          <p className="mt-1 flex gap-1.5 text-sm text-ink-700">
            <Icon name="pin" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              {s.address.flat}, {s.address.building}, {s.address.street}
              {s.address.landmark ? `, near ${s.address.landmark}` : ""}, {s.address.city} {s.address.pincode}
            </span>
          </p>
          {s.address.instructions && <p className="mt-1 rounded-lg bg-saffron-50 px-2 py-1 text-sm text-saffron-700">“{s.address.instructions}”</p>}
          <p className="mt-1 text-xs text-ink-500">
            Order #{s.number} · {units} item{units === 1 ? "" : "s"}
          </p>
        </div>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold text-burgundy-700">Package checklist</summary>
        <ul className="mt-2 space-y-1">
          {s.items.map((it, i) => (
            <li key={i}>
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-leaf-600" checked={checked.includes(i)} onChange={() => setChecked(checked.includes(i) ? checked.filter((x) => x !== i) : [...checked, i])} />
                <span className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-cream-50">
                  {it.image ? <Image src={it.image} alt="" fill sizes="40px" className="object-contain" /> : <PackArt name={it.name} brand={it.brand} className="size-full" />}
                </span>
                <span className="min-w-0">
                  <b>{it.qty} ×</b> {it.brand} {it.name} ({it.variantLabel})
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      {s.status === "out_for_delivery" && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a href={directions(s.address)} target="_blank" rel="noopener" className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-burgundy-600/30 font-semibold text-burgundy-700">
              <Icon name="nav" /> Navigate
            </a>
            <a href={`tel:${s.address.phone}`} className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-burgundy-600/30 font-semibold text-burgundy-700">
              <Icon name="phone" /> Call
            </a>
          </div>
          <Button size="lg" block className="mt-2 h-14" onClick={() => setSheet("deliver")}>
            {cod ? "Collect payment & mark delivered" : "Mark delivered"}
          </Button>
          <button className="mt-2 w-full py-2 text-sm font-semibold text-danger-600" onClick={() => setSheet("fail")}>
            Unable to deliver
          </button>
        </>
      )}
      {s.status === "delivered" && <p className="mt-3 text-sm font-semibold text-leaf-700">✓ Delivered{s.photo && " · photo saved"}</p>}
      {s.status === "delivery_failed" && <p className="mt-3 text-sm font-semibold text-danger-600">Not delivered — {s.attempts.at(-1)?.reason}. The shop will follow up.</p>}

      <Sheet open={sheet === "deliver"} onClose={() => setSheet(null)} title={`Deliver #${s.number}`}>
        <form ref={deliverForm} onSubmit={submit(delivered, (fd) => deliver(s.id, fd))} className="space-y-4">
          {cod ? (
            <>
              <p className="rounded-xl bg-saffron-50 p-3 text-center">
                Collect <b className="block text-3xl tabular-nums">{amount}</b>
              </p>
              <input type="hidden" name="amount" value={(s.amountToCollectPaise / 100).toFixed(2)} />
              {s.upi ? (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium text-ink-700">How is the customer paying?</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(["cash", "upi"] as const).map((m) => (
                      <label key={m} className="flex h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-cream-300 font-semibold has-checked:border-burgundy-600 has-checked:bg-burgundy-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-burgundy-600">
                        <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                        {m === "cash" ? "Cash" : "UPI"}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <input type="hidden" name="method" value="cash" />
              )}
              {upi && (
                <>
                  <figure className="rounded-2xl border-2 border-cream-300 bg-white p-3 text-center">
                    <p className="font-semibold">Show this to the customer</p>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a data: image made for this order, nothing to optimise */}
                    <img src={upi.qr} alt={`UPI QR code to pay ${amount} for order ${s.number}`} width={260} height={260} className="mx-auto w-full max-w-65" />
                    <figcaption className="text-sm text-ink-700">
                      <b className="block text-lg text-ink-900">{amount}</b>
                      to {upi.payee} · Order {s.number}
                      <span className="block break-all text-ink-500">{upi.vpa}</span>
                    </figcaption>
                  </figure>
                  <p className="text-sm text-ink-700">They scan it with any UPI app. The amount and order number are already filled in. Wait until their app says the payment went through.</p>
                  <Field label="UPI transaction ID (optional)" hint="On the customer’s screen after paying. It helps the shop find the payment.">
                    <Input name="reference" maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
                  </Field>
                </>
              )}
            </>
          ) : (
            <Notice tone="good">Prepaid: do not collect any money.</Notice>
          )}
          {s.codeLength > 0 && (
            <div className="space-y-2 rounded-xl bg-cream-100 p-3">
              {!noCode && (
                <>
                  <Field label={`Customer’s ${s.codeLength}-digit code`}>
                    {/* above the box, where the phone's keyboard doesn't cover it */}
                    <span id={`code-hint-${s.id}`} className="mb-1.5 block text-xs text-ink-500">
                      It’s on their order page{s.codeSent && `, and was sent by WhatsApp or SMS to the phone ending ${s.address.phone.slice(-4)}`}. Ask for it when you hand over the parcel.
                    </span>
                    <Input aria-describedby={`code-hint-${s.id}`} name="code" data-private required inputMode="numeric" autoComplete="off" pattern={`[0-9]{${s.codeLength}}`} maxLength={s.codeLength} className="text-center text-2xl font-bold tracking-[0.3em]" />
                  </Field>
                  {sendsCodes && s.codeLength === 6 && <SendCode id={s.id} sent={s.codeSent} phone={s.address.phone} />}
                </>
              )}
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="withoutCode" checked={noCode} onChange={(e) => setNoCode(e.target.checked)} className="size-5 shrink-0 accent-leaf-600" /> The customer can’t give the code
              </label>
            </div>
          )}
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink-700">Photo of the delivery (optional)</p>
            <ImagePicker name="photo" camera label="Take photo" hint="The parcel at the door. The customer and the shop can see it." />
          </div>
          <Textarea name="note" rows={2} required={noCode} placeholder={noCode ? "Who took the parcel? (for example: security guard Ramesh)" : "Note (optional)"} aria-label={noCode ? "Who took the parcel?" : "Note"} maxLength={300} />
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="confirm" required className="size-5 shrink-0 accent-leaf-600" />
            <span>{!cod ? "I handed over all packages." : upi ? `I handed over all packages, and saw the customer’s UPI payment of ${amount} go through.` : `I handed over all packages and collected ${amount} in cash.`}</span>
          </label>
          {err && <Notice tone="bad">{err}</Notice>}
          <Button size="lg" block variant="success" disabled={pending}>
            {pending ? "Saving…" : "Confirm delivered"}
          </Button>
        </form>
      </Sheet>

      <Sheet open={sheet === "fail"} onClose={() => setSheet(null)} title="Unable to deliver">
        <form ref={missedForm} onSubmit={submit(missed, (fd) => failDelivery(s.id, fd))} className="space-y-3">
          <fieldset className="space-y-2">
            {["Customer not reachable", "Customer not at address", "Address incomplete / not found", "Customer refused delivery", "Customer asked to reschedule", "Payment not available (COD)", "Other"].map((r, i) => (
              <label key={r} className="flex h-11 items-center gap-3 rounded-xl border border-cream-300 px-3 text-sm">
                <input type="radio" name="reason" value={r} required defaultChecked={i === 0} className="accent-burgundy-600" /> {r}
              </label>
            ))}
          </fieldset>
          <Textarea name="note" rows={2} placeholder="What happened? (optional)" aria-label="What happened?" maxLength={300} />
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink-700">Photo of the door or parcel (optional)</p>
            <ImagePicker name="photo" camera label="Take photo" hint="Only the shop can see it." />
          </div>
          {err && <Notice tone="bad">{err}</Notice>}
          <Button size="lg" block variant="danger" disabled={pending}>
            {pending ? "Saving…" : "Record unsuccessful attempt"}
          </Button>
          <p className="text-xs text-ink-500">Bring the package back to the shop. The shop will contact the customer.</p>
        </form>
      </Sheet>
    </li>
  );
}

/** The Cash tab's one action: everything in the partner's pocket goes to the shop to be counted. */
export function HandOverButton({ amount }: { amount: string }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Button
        block
        size="lg"
        disabled={pending}
        onClick={async () => {
          if (!(await ask({ title: `Give ${amount} to the shop now?`, body: "The shop counts it and confirms.", yes: "Hand over" }))) return;
          start(async () => {
            const r = await handOverCash().catch(offline);
            if (!r.ok) return setErr(r.error);
            setErr("");
            router.refresh();
          });
        }}
      >
        {pending ? "Saving…" : `I’m handing over ${amount}`}
      </Button>
      {err && <Notice tone="bad">{err}</Notice>}
    </div>
  );
}

export function DeliveryHome({ batches, shopPhone, sendsCodes }: { batches: BatchView[]; shopPhone: string; sendsCodes: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const all = batches.flatMap((b) => b.stops);
  const done = all.filter((s) => DONE.includes(s.status));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">My deliveries</h1>
        <a href={`tel:${shopPhone.replace(/\s/g, "")}`} className="flex items-center gap-1 rounded-full bg-white px-3 py-2 text-sm font-semibold shadow-sm">
          <Icon name="phone" className="size-4" /> Shop
        </a>
      </div>
      {batches.map((b) => {
        const total = b.stops.length;
        const n = b.stops.filter((s) => DONE.includes(s.status)).length;
        return (
          <div key={b.id} className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="flex justify-between text-sm font-semibold">
              <span>Batch {b.code}</span>
              <span className="text-ink-500">
                {n} of {total} completed
              </span>
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-cream-200" aria-hidden>
              <div className="h-full bg-leaf-600" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
            </div>
            {b.stops.some((s) => s.status === "ready_for_dispatch" || s.status === "rescheduled") && (
              <Button
                block
                size="lg"
                className="mt-3"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await startBatch(b.id).catch(offline);
                    if (!r.ok) return setErr(r.error);
                    router.refresh();
                  })
                }
              >
                I’ve picked up all packages
              </Button>
            )}
          </div>
        );
      })}
      {err && <Notice tone="bad">{err}</Notice>}
      <div className="grid grid-cols-2 rounded-xl bg-white p-1 shadow-sm" role="tablist">
        {(["pending", "done"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("h-11 rounded-lg text-sm font-semibold", tab === t ? "bg-burgundy-600 text-white" : "text-ink-700")}>
            {t === "pending" ? `Pending (${all.length - done.length})` : `Completed (${done.length})`}
          </button>
        ))}
      </div>
      <ul className="space-y-3">
        {(tab === "pending" ? all.filter((s) => !DONE.includes(s.status)) : done).map((s) => (
          <StopCard key={s.id} s={s} n={all.indexOf(s) + 1} sendsCodes={sendsCodes} />
        ))}
      </ul>
    </div>
  );
}
