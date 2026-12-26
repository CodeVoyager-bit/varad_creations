"use client";
import { useState, useSyncExternalStore } from "react";
import { rupees } from "@/lib/money";
import { UPI_APPS, upiAppHref } from "@/lib/upi-apps";
import { CopyText, PaymentForm } from "./order-customer";
import { cx, Icon, Notice } from "./ui";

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

/**
 * Paying a UPI order: pick an app on a phone, or scan / type the UPI ID. The QR code and UPI ID are always there,
 * because some UPI apps refuse payments started from a website. Paying here proves nothing to us: the customer
 * then says they paid, and the shop checks its account.
 */
export function UpiPay({ orderId, amountPaise, payee, vpa, note, link, qr, missingApp, claimed, clarified, existingRef }: { orderId: string; amountPaise: number; payee: string; vpa: string; note: string; link: string; qr: string; missingApp?: string; claimed?: boolean; clarified?: boolean; existingRef?: string }) {
  const on = useSyncExternalStore(never, device, () => null);
  const last = useSyncExternalStore(never, lastApp, () => null);
  const [tried, setTried] = useState("");
  const amount = rupees(amountPaise);
  const missing = UPI_APPS.find((a) => a.id === missingApp);
  const pick = (id: string, name: string) => {
    setTried(name);
    try {
      localStorage.setItem(LAST_APP, id);
    } catch {}
  };
  const tile = (id: string) => cx("flex min-h-16 items-center gap-2.5 rounded-xl border-2 bg-white px-2.5 py-2 text-left text-[15px] font-semibold text-ink-900 active:scale-[0.98]", last === id ? "border-burgundy-600" : "border-cream-300");
  const badge = "grid size-8 shrink-0 place-items-center rounded-full bg-cream-200 text-sm font-bold text-ink-900";
  return (
    <div className="space-y-4">
      {missing && !tried && <Notice tone="warn">{missing.name} isn’t on this phone. Pick another app, or use the QR code.</Notice>}
      <div className="rounded-xl bg-cream-100 px-4 py-3">
        <p className="text-sm text-ink-700">Pay exactly</p>
        <p className="font-display text-3xl font-extrabold tabular-nums text-ink-900">{amount}</p>
        <p className="mt-1 text-sm text-ink-700">This amount is only for your order. Please don’t round it, or we can’t tell the payment is yours.</p>
      </div>

      {/* before the page knows the device, screen width decides, so nothing jumps */}
      <div className={cx("space-y-2", on === "desktop" ? "hidden" : on === null && "md:hidden")}>
        <h3 className="text-sm font-semibold">Choose your UPI app</h3>
        <div className="grid grid-cols-2 gap-2">
          {UPI_APPS.map((a) => (
            <a key={a.id} href={on === "android" || on === "ios" ? upiAppHref(a, on, link, `${location.origin}/orders/${orderId}?noapp=${a.id}`) : link} onClick={() => pick(a.id, a.name)} className={tile(a.id)}>
              <span aria-hidden className={badge}>
                {a.mark}
              </span>
              <span className="leading-tight">
                {a.name}
                {last === a.id && <span className="block text-xs font-normal text-ink-500">Used last time</span>}
              </span>
            </a>
          ))}
          {on !== "ios" && (
            <a href={link} onClick={() => pick("any", "your UPI app")} className={tile("any")}>
              <span aria-hidden className={badge}>
                <Icon name="grid" className="size-4" />
              </span>
              <span className="leading-tight">
                Other app
                <span className="block text-xs font-normal text-ink-500">BHIM, bank apps</span>
              </span>
            </a>
          )}
        </div>
      </div>

      <details open={on === "desktop" || !!missing} className="rounded-xl border border-cream-300 p-3">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-burgundy-700">{on === "desktop" ? "Scan with your phone" : on === null ? "Use the QR code or UPI ID" : "App didn’t open or refused? Use the QR code or UPI ID"}</summary>
        <div className="grid items-center gap-4 pt-2 sm:grid-cols-[180px_1fr]">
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
        Before you enter your PIN, check that the name is <b>{payee}</b>.
      </p>

      {!claimed && (
        <div className="space-y-3 border-t border-cream-200 pt-4">
          <div aria-live="polite">
            <h3 className="font-semibold">{tried ? `Back from ${tried}?` : "Finished paying?"}</h3>
            <p className="text-sm text-ink-700">Tell us, so we can check our account and confirm your order.</p>
          </div>
          <PaymentForm orderId={orderId} label={`I’ve paid ${amount}`} quiet={!tried && on !== "desktop"} detailsOpen={clarified} existingRef={existingRef} />
        </div>
      )}
    </div>
  );
}
