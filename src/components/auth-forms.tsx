"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { completeRegistration, startRegistration } from "@/app/actions/auth";
import { authClient } from "@/lib/auth-client";
import { clearDrafts, draftsBelongTo, useDraft } from "@/lib/draft";
import { safeNext } from "@/lib/safe-next";
import { tenDigits } from "@/lib/typed";
import { Button, Field, Input, Notice, offline } from "./ui";

/** What to tell someone when the sign-in service said no. */
const why = (e: string | { status: number }, limited: string, wrong: string) => (typeof e === "string" ? e : e.status === 429 ? limited : e.status >= 500 ? "Something went wrong. Please try again." : wrong);
// a full load: router.replace() followed by router.refresh() sometimes stayed on this page, signed in
const enter = (path: string) => window.location.replace(path);

const DIFFERENT = "The two passwords are different.";
const SENDER = "MiniMoth, the service that sends our codes";

/**
 * On these pages the number, the name and the step survive a refresh for as long as a code works: phones
 * often reload the page while someone is in WhatsApp reading the code. The code and passwords are never kept.
 */
const MINUTES = 15;

const e164 = (ten: string) => `+91${ten}`;

/** `autoFocus` only when coming back to correct the number: on a first visit it would open the phone's keyboard. */
export function PhoneInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Field label="Mobile number">
      <div className="flex">
        <span className="grid h-11 place-items-center rounded-l-xl border border-r-0 border-cream-300 bg-cream-100 px-3 text-sm font-semibold text-ink-700">+91</span>
        <Input
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          required
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(tenDigits(e.target.value))}
          className="rounded-l-none"
          placeholder="98XXXXXXXX"
          name="phone"
        />
      </div>
    </Field>
  );
}

/** `match`: the password this one must repeat. The browser then refuses to send the form and says why. */
function PasswordInput(p: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string; match?: string }) {
  const [show, setShow] = useState(false);
  const differs = p.match !== undefined && p.value !== p.match;
  return (
    // said only once as much has been typed, not from the first letter on
    <Field label={p.label} hint={p.hint} error={differs && p.value.length >= p.match!.length && p.value ? DIFFERENT : undefined}>
      <div className="relative">
        <Input ref={(el) => el?.setCustomValidity(differs ? DIFFERENT : "")} type={show ? "text" : "password"} autoComplete={p.autoComplete} required minLength={8} maxLength={128} value={p.value} onChange={(e) => p.onChange(e.target.value)} className="pr-16" />
        <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-xs font-semibold text-burgundy-700">
          {show ? "Hide" : "Show"}
        </button>
      </div>
    </Field>
  );
}

function ChangeNumber({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-1 block min-h-8 font-semibold underline">
      Wrong number? Change it
    </button>
  );
}

/** Keeps the page to go back to while someone moves between sign in, register and reset. */
const withNext = (path: string, sp: { get(k: string): string | null }) => {
  const next = safeNext(sp.get("next"));
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
};

export function LoginForm() {
  const sp = useSearchParams();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const next = safeNext(sp.get("next"));
  const draft = useDraft("login", phone, setPhone, "", MINUTES);

  const done = (user?: { id?: string; role?: string }) => {
    draft.done();
    draftsBelongTo(user?.id ?? "");
    setPassword("");
    enter(next ?? (user?.role === "admin" ? "/admin" : user?.role === "delivery" ? "/delivery" : "/"));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const r = await authClient.signIn.phoneNumber({ phoneNumber: e164(phone), password, rememberMe: true }).catch(offline);
    if (r.error === null) return done((r.data as { user?: { id?: string; role?: string } }).user); // stays busy until the next page is there
    setBusy(false);
    setErr(why(r.error, "Too many attempts. Please wait a few minutes.", "Incorrect mobile number or password."));
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <PhoneInput value={phone} onChange={setPhone} />
      <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
      {err && <Notice tone="bad">{err}</Notice>}
      <Button block size="lg" disabled={busy || phone.length !== 10}>
        {busy ? "Please wait…" : "Sign in"}
      </Button>
      <div className="flex justify-between text-sm">
        <Link href={withNext("/forgot-password", sp)} className="font-semibold text-burgundy-700 hover:underline">
          Forgot password?
        </Link>
        <Link href={withNext("/register", sp)} className="font-semibold text-burgundy-700 hover:underline">
          Create an account
        </Link>
      </div>
    </form>
  );
}

export function RegisterForm() {
  const sp = useSearchParams();
  const [step, setStep] = useState<"phone" | "verify">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState<{ text: string; exists?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useDraft<{ phone: string; name: string; step: "phone" | "verify" }>("register", { phone, name, step }, (d) => (setPhone(d.phone), setName(d.name), setStep(d.step)), { phone: "", name: "", step: "phone" }, MINUTES);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setErr(null);
    setBusy(true);
    const r = await startRegistration(phone).catch(offline);
    setBusy(false);
    if (!r.ok) return setErr({ text: r.error, exists: "exists" in r && r.exists });
    setStep("verify");
  }

  async function finish(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    const r = await completeRegistration({ phone, code, name, password }).catch(offline);
    if (!r.ok) {
      setBusy(false);
      return setErr({ text: r.error, exists: "exists" in r && r.exists });
    }
    clearDrafts(); // a new account: whatever is here was typed by somebody else, or just now
    setPassword(""); // the route stays mounted (hidden) after navigation
    setAgain("");
    enter(safeNext(sp.get("next")) ?? "/");
  }

  const problem = err && (
    <Notice tone="bad">
      {err.text}
      {err.exists && (
        <span className="mt-1 flex gap-3">
          <Link href={withNext("/login", sp)} className="font-semibold underline">
            Sign in
          </Link>
          <Link href={withNext("/forgot-password", sp)} className="font-semibold underline">
            Reset password
          </Link>
        </span>
      )}
    </Notice>
  );
  if (step === "phone")
    return (
      <form onSubmit={send} className="space-y-4">
        <PhoneInput value={phone} onChange={setPhone} autoFocus={!!phone} />
        <p className="text-xs text-ink-500">We’ll send a one-time code by WhatsApp or SMS to confirm this number is yours. It comes from {SENDER}. You’ll sign in with your number and password afterwards.</p>
        {problem}
        <Button block size="lg" disabled={busy || phone.length !== 10}>
          {busy ? "Sending…" : "Send code"}
        </Button>
      </form>
    );
  return (
    <form onSubmit={finish} className="space-y-4">
      <Notice tone="info">
        Code sent to +91 {phone}. Look for a WhatsApp or SMS message from {SENDER}.
        <ChangeNumber
          onClick={() => {
            setStep("phone");
            setCode("");
            setErr(null);
          }}
        />
      </Notice>
      <Field label="One-time code">
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      </Field>
      <Field label="Your name">
        <Input autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <PasswordInput label="Create a password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 8 characters." />
      <PasswordInput label="Confirm password" value={again} onChange={setAgain} autoComplete="new-password" match={password} />
      {problem}
      <Button block size="lg" disabled={busy || code.length !== 6}>
        {busy ? "Creating account…" : "Verify & create account"}
      </Button>
      <button type="button" onClick={() => send()} disabled={busy} className="w-full text-sm font-semibold text-burgundy-700">
        Resend code
      </button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const sp = useSearchParams();
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "reset" | "done">("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const started = { phone: "", step: "phone" as "phone" | "reset" };
  useDraft("forgot-password", step === "done" ? started : { phone, step }, (d) => (setPhone(d.phone), setStep(d.step)), started, MINUTES);

  async function request(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    setBusy(true);
    const r = await authClient.phoneNumber.requestPasswordReset({ phoneNumber: e164(phone) }).catch(offline);
    setBusy(false);
    if (r.error) return setErr(why(r.error, "Too many requests. Please wait 10 minutes.", "Something went wrong. Please try again."));
    setStep("reset");
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const r = await authClient.phoneNumber.resetPassword({ phoneNumber: e164(phone), otp: otp.trim(), newPassword: password }).catch(offline);
    setBusy(false);
    if (r.error) return setErr(why(r.error, "Too many attempts. Please wait and request a new code.", "That code is incorrect or has expired."));
    setStep("done");
  }

  if (step === "done")
    return (
      <div className="space-y-4">
        <Notice tone="good" title="Password updated">
          Sign in with your new password.
        </Notice>
        <Button block size="lg" onClick={() => router.push(withNext("/login", sp))}>
          Go to sign in
        </Button>
      </div>
    );
  if (step === "phone")
    return (
      <form onSubmit={request} className="space-y-4">
        <PhoneInput value={phone} onChange={setPhone} autoFocus={!!phone} />
        {err && <Notice tone="bad">{err}</Notice>}
        <Button block size="lg" disabled={busy || phone.length !== 10}>
          {busy ? "Please wait…" : "Send reset code"}
        </Button>
      </form>
    );
  return (
    <form onSubmit={reset} className="space-y-4">
      <Notice tone="info">
        If +91 {phone} has an account, a code is on its way by WhatsApp or SMS from {SENDER}.
        <ChangeNumber
          onClick={() => {
            setStep("phone");
            setOtp("");
            setErr("");
          }}
        />
      </Notice>
      <Field label="One-time code">
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
      </Field>
      <PasswordInput label="New password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 8 characters." />
      <PasswordInput label="Confirm new password" value={again} onChange={setAgain} autoComplete="new-password" match={password} />
      {err && <Notice tone="bad">{err}</Notice>}
      <Button block size="lg" disabled={busy || otp.length !== 6}>
        {busy ? "Saving…" : "Set new password"}
      </Button>
      <button type="button" onClick={() => request()} disabled={busy} className="w-full text-sm font-semibold text-burgundy-700">
        Resend code
      </button>
    </form>
  );
}
