"use client";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { cancelMyOrder, createSupportRequest, respondToSubstitution, submitPayment } from "@/app/actions/customer";
import { useDraft, useFormDraft } from "@/lib/draft";
import { ImagePicker } from "./image-picker";
import { Button, Field, Icon, Input, Notice, Select, Textarea, offline, onFormSubmit } from "./ui";

export function Countdown({ until }: { until: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const now = () => Math.max(0, new Date(until).getTime() - Date.now());
    const tick = () => setLeft(now());
    tick();
    const t = setInterval(tick, 1000);
    // the order is cancelled then: take the pay buttons away at once, or someone pays for nothing
    const end = setTimeout(() => router.refresh(), now() + 1000);
    return () => {
      clearInterval(t);
      clearTimeout(end);
    };
  }, [until, router]);
  if (left == null) return null;
  if (!left) return <span className="font-semibold text-danger-600">Payment window ended</span>;
  const [h, m, sec] = [Math.floor(left / 3600_000), Math.floor(left / 60000) % 60, Math.floor(left / 1000) % 60].map((n) => String(n).padStart(2, "0"));
  return (
    <span className="font-semibold tabular-nums" aria-live="off">
      {h === "00" ? `${m}:${sec}` : `${h}:${m}:${sec}`} left to pay
    </span>
  );
}

export function CopyText({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState("");
  const say = (what: string) => {
    setSaid(what);
    setTimeout(() => setSaid(""), 2000);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="min-h-9 rounded-lg bg-cream-200 px-3 text-xs font-semibold text-ink-700"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            say("Copied");
          } catch {
            say("Couldn’t copy. Press and hold the text instead.");
          }
        }}
        aria-label={`Copy ${label}`}
      >
        Copy
      </button>
      {/* outside the button, so screen readers announce it too */}
      <span role="status" className="text-xs font-medium text-leaf-700">
        {said}
      </span>
    </span>
  );
}

const PROOF = [
  ["id", "Transaction ID", "edit"],
  ["shot", "Screenshot", "upload"],
] as const;

/**
 * "I've paid": one tap is enough. A transaction ID or a screenshot, never both, only helps the shop find the payment sooner.
 * `proof`: "optional" offers them above the button; "only" is for someone who already said they paid.
 */
export function PaymentForm({ orderId, label, existingRef, proof, variant = "success" }: { orderId: string; label: string; existingRef?: string; proof?: "optional" | "only"; variant?: "success" | "secondary" }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [kind, setKind] = useState<string>(existingRef ? "id" : "");
  const [pending, start] = useTransition();
  const { ref, done } = useFormDraft(proof && `pay:${orderId}`);
  const sent = useRef(false);
  // once sent, this form makes way for the shop's answer at the top of the page: go there, or it is missed
  useEffect(
    () => () => {
      if (!sent.current) return;
      window.scrollTo({ top: 0 });
      document.getElementById("pay-status")?.focus({ preventScroll: true });
    },
    [],
  );
  const submit = (fd: FormData) =>
    start(async () => {
      setErr("");
      fd.set("orderId", orderId);
      const r = await submitPayment(fd).catch(offline);
      if (!r.ok) return setErr(r.error);
      done();
      sent.current = true;
      router.refresh();
    });
  return (
    <form
      ref={ref}
      method="post"
      onSubmit={(e) => onFormSubmit(submit)(e)}
      className="space-y-3"
    >
      {proof && (
        <>
          <fieldset>
            <legend className="font-semibold">Help us find it faster (optional)</legend>
            <p className="text-sm text-ink-700">Add any one of these. You don’t need both.</p>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              {PROOF.map(([value, name, icon], i) => (
                <Fragment key={value}>
                  {i > 0 && <span className="text-sm font-semibold text-ink-500">or</span>}
                  <label className="flex min-h-18 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-cream-300 bg-white text-sm font-semibold text-ink-900 has-checked:border-burgundy-600 has-checked:bg-burgundy-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-burgundy-600">
                    <input type="radio" name="proofKind" value={value} defaultChecked={value === "id" && !!existingRef} onChange={() => setKind(value)} className="sr-only" />
                    <Icon name={kind === value ? "check" : icon} className="size-5 text-burgundy-700" />
                    {name}
                  </label>
                </Fragment>
              ))}
            </div>
          </fieldset>
          {kind === "id" && (
            <Field label="UPI transaction ID / UTR" hint="The 12-digit number your UPI app shows after paying.">
              <Input name="reference" minLength={6} maxLength={35} required={proof === "only"} defaultValue={existingRef} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </Field>
          )}
          {kind === "shot" && <ImagePicker name="proof" label="Choose screenshot" hint="Visible only to the shop · up to 4 MB" required={proof === "only"} />}
        </>
      )}
      {err && <Notice tone="bad">{err}</Notice>}
      {(proof !== "only" || kind) && (
        <Button block size="lg" variant={variant} disabled={pending}>
          {pending ? "Sending…" : label}
        </Button>
      )}
    </form>
  );
}

export function CancelOrder({ orderId }: { orderId: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("Changed my mind");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="secondary" onClick={() => ref.current?.showModal()}>
        Cancel order
      </Button>
      <dialog ref={ref} className="sheet" aria-label="Cancel order">
        <div className="space-y-3 p-5">
          <h2 className="font-display text-xl font-semibold">Cancel this order?</h2>
          <Field label="Reason">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              {["Changed my mind", "Ordered by mistake", "Want to change items or address", "Delivery time doesn't suit me", "Other"].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </Field>
          {err && <Notice tone="bad">{err}</Notice>}
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => ref.current?.close()}>
              Keep order
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await cancelMyOrder(orderId, reason).catch(offline);
                  if (!r.ok) return setErr(r.error);
                  ref.current?.close();
                  router.refresh();
                })
              }
            >
              {pending ? "Cancelling…" : "Yes, cancel"}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

export function SubstitutionDecision({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const decide = (approve: boolean) =>
    start(async () => {
      const r = await respondToSubstitution(orderId, approve).catch(offline);
      if (!r.ok) return setErr(r.error);
      router.refresh();
    });
  return (
    <div className="space-y-2">
      {err && <Notice tone="bad">{err}</Notice>}
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={pending} onClick={() => decide(false)}>
          Decline
        </Button>
        <Button variant="success" className="flex-1" disabled={pending} onClick={() => decide(true)}>
          Approve changes
        </Button>
      </div>
    </div>
  );
}

const TOPICS: [string, string][] = [
  ["wrong_item", "Wrong item received"],
  ["damaged", "Damaged or leaking pack"],
  ["expired", "Expired or near-expiry product"],
  ["missing", "Item missing"],
  ["cancellation", "Cancel after packing started"],
  ["payment", "Payment or refund question"],
  ["other", "Something else"],
];

export function SupportForm({ orderId, topics = TOPICS }: { orderId?: string; topics?: [string, string][] }) {
  const router = useRouter();
  const [topic, setTopic] = useState(topics[0][0]);
  const [message, setMessage] = useState("");
  useDraft(`support:${orderId ?? "account"}`, { topic, message }, (d) => (setTopic(d.topic), setMessage(d.message)), { topic: topics[0][0], message: "" });
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        start(async () => {
          const r = await createSupportRequest({ orderId, topic: topic as "other", message }).catch(offline);
          if (!r.ok) return setRes({ ok: false, text: r.error });
          setRes({ ok: true, text: `Request ${r.ticket} received. We acknowledge requests within 48 hours.` });
          form.reset(); // or the emptied box turns red
          setTopic(topics[0][0]);
          setMessage("");
          router.refresh();
        });
      }}
    >
      <Field label="What's the issue?">
        <Select value={topic} onChange={(e) => setTopic(e.target.value)}>
          {topics.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Details">
        <Textarea required minLength={5} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Tell us what happened. For damaged or wrong items, keep the pack until we respond." />
      </Field>
      {res && <Notice tone={res.ok ? "good" : "bad"}>{res.text}</Notice>}
      <Button variant="secondary" disabled={pending}>
        {pending ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}
