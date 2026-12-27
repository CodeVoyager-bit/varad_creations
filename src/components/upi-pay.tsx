"use client";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { rupees } from "@/lib/money";
import { IPHONE_UPI_APPS, iphoneAppHref } from "@/lib/upi-apps";
import { CopyText, PaymentForm } from "./order-customer";
import { Button, cx, Icon, Notice } from "./ui";

const LAST_APP = "vc-upi-app";
const lastApp = () => {
  try {
    return localStorage.getItem(LAST_APP);
  } catch {
    return null;
  }
};
const device = () => {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  // an iPad says it is a Mac, but a Mac has no touch screen
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : "desktop";
};
const never = () => () => {};

/** They left to pay. Kept outside the page, because a phone short of memory loads the page anew on coming back. */
const AWAY = (orderId: string) => `vc-paying:${orderId}`;
const store = <T,>(f: (s: Storage) => T) => {
  try {
    return f(sessionStorage);
  } catch {
    return null; // blocked: they are not asked, and the button in step 2 is still there
  }
};

function Step({ n, title, children, className }: { n: number; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <li className={cx("space-y-3", className)}>
      <h3 className="flex items-start gap-2.5 text-lg font-semibold leading-7 text-ink-900">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink-900 text-sm font-bold text-white">
          <span className="sr-only">Step </span>
          {n}
        </span>
        <span>{title}</span>
      </h3>
      {children}
    </li>
  );
}

/**
 * Paying a UPI order in three steps: pay in an app (or scan / type the UPI ID), come back and say so, wait for the shop's check.
 * The QR code and UPI ID are always there, because some UPI apps refuse payments started from a website. Paying proves
 * nothing to us and we can't see it happen, so on coming back from the app they are asked outright.
 * `payOnly`: just the first step, for someone who already told us, or whose payment the shop couldn't find.
 */
export function UpiPay({ orderId, amountPaise, payee, vpa, note, link, qr, checkTime, payOnly }: { orderId: string; amountPaise: number; payee: string; vpa: string; note: string; link: string; qr: string; checkTime?: string; payOnly?: boolean }) {
  const on = useSyncExternalStore(never, device, () => null);
  const last = useSyncExternalStore(never, lastApp, () => null);
  const [tried, setTried] = useState("");
  const asked = useRef<HTMLDialogElement>(null);
  const [stuck, setStuck] = useState(false); // tapped, but this page never left the screen
  const [showQr, setShowQr] = useState(false);
  const amount = rupees(amountPaise);

  useEffect(() => {
    if (payOnly) return;
    const back = () => {
      if (document.visibilityState !== "visible" || !store((s) => s.getItem(AWAY(orderId)))) return;
      store((s) => s.removeItem(AWAY(orderId)));
      if (!asked.current?.open) asked.current?.showModal();
    };
    back();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [orderId, payOnly]);

  /** Whatever they do next to pay takes them away from this page. */
  const leaving = () => document.addEventListener("visibilitychange", () => store((s) => s.setItem(AWAY(orderId), "1")), { once: true });

  function opening(name: string, id?: string) {
    leaving();
    setTried(name);
    setStuck(false);
    // an app that opens takes the screen from this page; when it isn't on the phone, nothing happens at all
    const timer = setTimeout(() => {
      setStuck(true);
      setShowQr(true);
    }, 2500);
    const left = () => {
      clearTimeout(timer);
      setStuck(false);
      try {
        if (id) localStorage.setItem(LAST_APP, id);
      } catch {}
    };
    window.addEventListener("blur", left, { once: true });
    document.addEventListener("visibilitychange", left, { once: true });
  }

  const how = (
    <div className="space-y-3">
      <p className="text-sm text-ink-700">Please don’t round it: this amount tells us the payment is yours.</p>

      {/* before the page knows the device, screen width decides, so nothing jumps */}
      <div className={cx("space-y-2", on === "desktop" ? "hidden" : on === null && "md:hidden")}>
        {on === "ios" ? (
          <>
            <h3 className="text-sm font-semibold">Pick a UPI app you have</h3>
            <div className="grid grid-cols-3 gap-2">
              {IPHONE_UPI_APPS.map((a) => (
                <a key={a.id} href={iphoneAppHref(a, link)} onClick={() => opening(a.name, a.id)} className={cx("flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border-2 bg-white px-1 py-2 text-center text-sm font-semibold leading-tight text-ink-900 active:scale-[0.98]", last === a.id ? "border-burgundy-600" : "border-cream-300")}>
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-cream-200 text-sm font-bold text-ink-900">
                    {a.mark}
                  </span>
                  {a.name}
                </a>
              ))}
            </div>
          </>
        ) : (
          <>
            {/* a plain link: a routed one would not leave the site */}
            <a href={link} onClick={() => opening("your UPI app")} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-burgundy-600 px-4 text-base font-semibold text-white active:bg-burgundy-800">
              Pay {amount} with a UPI app
            </a>
          </>
        )}
        <div aria-live="polite">{stuck && <Notice tone="warn">{on === "ios" ? `${tried} didn’t open. It may not be on this phone. Pick another app, or use the QR code below.` : "No UPI app opened on this phone. Use the QR code or UPI ID below."}</Notice>}</div>
      </div>

      <details open={on === "desktop" || showQr} className="rounded-xl border border-cream-300 px-3 open:pb-3">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-burgundy-700">{on === "desktop" ? "Scan with your phone" : "Use the QR code or UPI ID instead"}</summary>
        <div className="grid grid-cols-1 items-center gap-4 pt-2 sm:grid-cols-[180px_minmax(0,1fr)]" onClick={leaving}>
          <div className="text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data: image made for this order, nothing to optimise */}
            <img src={qr} alt={`UPI QR code to pay ${amount}`} width={176} height={176} className="mx-auto rounded-xl border border-cream-300" />
            <a href={qr} download={`pay-${note.replace(/\W+/g, "-")}.png`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-burgundy-700">
              <Icon name="download" className="size-4" /> Save QR
            </a>
          </div>
          <div className="space-y-2 text-sm">
            <p>Scan it with any UPI app. On this same phone, save it and choose “upload from gallery” in the app’s scanner.</p>
            <p className="flex flex-wrap items-center gap-2">
              UPI ID: <b className="break-all">{vpa}</b> <CopyText text={vpa} label="UPI ID" />
            </p>
            <p className="flex flex-wrap items-center gap-2">
              Amount: <b>{amount}</b> <CopyText text={(amountPaise / 100).toFixed(2)} label="amount" />
            </p>
            <p>
              Note: <b>{note}</b>
            </p>
          </div>
        </div>
      </details>
      <p className="text-sm text-ink-700">
        Check the name before your PIN: <b>{payee}</b>
      </p>

    </div>
  );
  const exactly = (
    <>
      Pay exactly <b className="font-display text-2xl font-extrabold tabular-nums">{amount}</b>
    </>
  );
  if (payOnly)
    return (
      <div className="space-y-2">
        <p className="text-lg font-semibold">{exactly}</p>
        {how}
      </div>
    );
  return (
    <>
      <ol className="space-y-6">
        <Step n={1} title={exactly}>
          {how}
        </Step>
        <Step n={2} title="Come back here and tap “I’ve paid”" className="rounded-2xl border-2 border-leaf-600 bg-leaf-50 p-3">
          <PaymentForm orderId={orderId} label={`I’ve paid ${amount}`} />
          <p className="text-sm text-ink-700">We can’t see your payment by ourselves. If you don’t tell us, the order is cancelled when the time runs out.</p>
        </Step>
        <Step n={3} title="We check it and confirm your order">
          <p className="text-sm text-ink-700">It isn’t instant. Checking usually takes {checkTime}.</p>
        </Step>
      </ol>
      <dialog ref={asked} className="sheet max-w-md!" aria-labelledby={`paid-${orderId}`}>
        <div className="space-y-4 p-5">
          <h2 id={`paid-${orderId}`} className="font-display text-2xl font-semibold text-balance">
            Did you pay {amount}?
          </h2>
          <p className="text-ink-700">We can’t see your payment by ourselves. Tell us, and we’ll check our account and confirm your order.</p>
          <PaymentForm orderId={orderId} label={`Yes, I’ve paid ${amount}`} />
          <Button block size="lg" variant="secondary" onClick={() => asked.current?.close()}>
            No, not yet
          </Button>
        </div>
      </dialog>
    </>
  );
}
