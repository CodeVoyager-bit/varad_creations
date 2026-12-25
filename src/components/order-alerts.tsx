"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { rupees } from "@/lib/money";
import type { WaitingOrder } from "@/server/orders";
import { Sheet } from "./admin-nav";
import { Button, Icon } from "./ui";

const KEY = "varad-order-alerts";
const EVERY_MS = 20_000;

// The switch lives in this browser, so the shop's tablet can ring while a phone stays quiet.
const reread = () => window.dispatchEvent(new Event("storage"));
const subscribe = (fn: () => void) => {
  window.addEventListener("storage", fn);
  return () => window.removeEventListener("storage", fn);
};
const isOn = () => localStorage.getItem(KEY) !== "off";
const permission = () => ("Notification" in window ? Notification.permission : "unsupported");

let audio: AudioContext | undefined;
/** Browsers keep a page silent until it has been tapped, so this runs on every tap. */
async function wake() {
  audio ??= new AudioContext();
  if (audio.state !== "running") await audio.resume();
}

/** Two rising notes, twice. Made in the browser, so there's no sound file to load. */
function chime() {
  if (audio?.state !== "running") return;
  const ctx = audio;
  [880, 1320, 880, 1320].forEach((hz, i) => {
    const at = ctx.currentTime + 0.02 + i * 0.2;
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    tone.frequency.value = hz;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    tone.connect(volume).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.4);
  });
}

/** The computer's or phone's own notification, for when another tab or app is in front. */
async function notify(title: string, href: string) {
  if (document.hasFocus() || permission() !== "granted") return;
  const worker = await navigator.serviceWorker?.getRegistration();
  if (worker) await worker.showNotification(title, { data: { href } }); // the only way on Android; tap handled in sw.js
  else new Notification(title).onclick = () => window.focus();
}

const titleOf = (orders: WaitingOrder[]) => (orders.length === 1 ? `New order ${orders[0].number} · ${rupees(orders[0].totalPaise)}` : `${orders.length} new orders`);
const hrefOf = (orders: WaitingOrder[]) => (orders.length === 1 ? `/admin/orders/${orders[0].id}` : "/admin/orders?tab=new");

/**
 * Header button and pop-up. While Admin is open it asks for waiting orders every 20 seconds; one it
 * hasn't seen before rings, pops up and refreshes the page's numbers. If it can no longer ask
 * (signed out, no connection) it says so, because silence would look like "no orders".
 */
export function OrderAlerts() {
  const router = useRouter();
  const on = useSyncExternalStore(subscribe, isOn, () => true);
  const allowed = useSyncExternalStore(subscribe, permission, () => "unsupported");
  const [fresh, setFresh] = useState<WaitingOrder[]>([]);
  const [problem, setProblem] = useState<"signed-out" | "offline" | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const popup = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!on) {
      seen.current = null;
      return;
    }
    let stopped = false;
    let failed = 0;
    const ask = async () => {
      try {
        const r = await fetch("/api/admin/new-orders", { signal: AbortSignal.timeout(15_000) });
        if (stopped) return;
        if (r.status === 401) {
          stop();
          setProblem("signed-out");
          return chime();
        }
        if (!r.ok) throw new Error(String(r.status));
        const waiting: WaitingOrder[] = await r.json();
        if (stopped) return;
        failed = 0;
        setProblem(null);
        const before = seen.current; // null on the first ask, which only learns what is already waiting
        const added = before ? waiting.filter((o) => !before.has(o.id)) : [];
        seen.current = new Set([...(before ?? []), ...waiting.map((o) => o.id)]);
        // orders accepted meanwhile, here or by someone else, leave the pop-up
        setFresh((cur) => [...added, ...cur.filter((o) => waiting.some((w) => w.id === o.id))]);
        if (!added.length) return;
        chime();
        router.refresh();
        await notify(titleOf(added), hrefOf(added)).catch(() => {});
      } catch {
        if (!stopped && ++failed === 3) setProblem("offline");
      }
    };
    const timer = setInterval(ask, EVERY_MS);
    const stop = () => {
      stopped = true;
      clearInterval(timer);
    };
    // timers slow down in a background tab: catch up the moment it's looked at again
    const onVisible = () => document.visibilityState === "visible" && !stopped && void ask();
    const onTap = () => void wake().catch(() => {});
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", onTap);
    document.addEventListener("keydown", onTap);
    void ask();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", onTap);
      document.removeEventListener("keydown", onTap);
    };
  }, [on, router]);

  const text = !on ? null : problem === "signed-out" ? "You’ve been signed out, so new orders won’t ring here." : problem === "offline" ? "Can’t reach the shop. New orders won’t ring until the connection is back." : fresh.length ? titleOf(fresh) : null;
  // a manual popover sits above everything, and outside the blurred header that would trap "fixed"
  useEffect(() => {
    popup.current?.togglePopover?.(text !== null);
  }, [text]);

  const dismiss = () => {
    setFresh([]);
    setProblem(null);
  };
  const link = problem === "signed-out" ? { href: "/login?next=/admin", label: "Sign in" } : problem ? null : { href: hrefOf(fresh), label: fresh.length > 1 ? "See orders" : "Open order" };

  return (
    <>
      <Sheet
        title="New-order alerts"
        buttonClass="grid size-11 cursor-pointer place-items-center rounded-full bg-white text-ink-700 ring-1 ring-black/5 hover:text-ink-900"
        button={
          <>
            <Icon name={on ? "sound" : "mute"} />
            <span className="sr-only">New-order alerts: {on ? "on" : "off"}</span>
          </>
        }
      >
        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-2xl bg-white px-4 font-semibold text-ink-900">
          Ring when an order comes in
          <input
            type="checkbox"
            role="switch"
            className="size-6 accent-burgundy-600"
            checked={on}
            onChange={(e) => {
              localStorage.setItem(KEY, e.target.checked ? "on" : "off");
              dismiss();
              reread();
            }}
          />
        </label>
        {on && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void wake().then(chime, () => {})}>
              Play the sound
            </Button>
            {allowed === "default" && (
              <Button type="button" onClick={() => void Notification.requestPermission().then(reread)}>
                Also show when I’m in another tab
              </Button>
            )}
          </div>
        )}
        {on && allowed === "denied" && <p className="text-sm text-saffron-700">Notifications are blocked for this site, so you’ll only see alerts on this page. You can allow them in the browser’s site settings.</p>}
        <p className="text-sm text-ink-500">Works while Admin is open in this browser. After opening Admin, tap the page once so the browser lets it play sound. This setting is only for this device.</p>
      </Sheet>
      <p className="sr-only" aria-live="assertive">
        {text}
      </p>
      <div ref={popup} popover="manual" role="region" aria-label="New-order alert" className="no-print fixed inset-x-3 bottom-[calc(5.5rem+var(--safe-bottom))] top-auto m-0 mx-auto w-auto max-w-md rounded-2xl bg-ink-900 p-3 text-white shadow-xl md:bottom-6 md:left-auto md:right-6 md:mx-0">
        {text && (
          <div className="flex items-center gap-3">
            <Icon name={problem ? "alert" : "bell"} className="size-6 shrink-0 text-saffron-400" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{text}</p>
              {!problem && fresh.length === 1 && (
                <p className="text-sm text-white/75">
                  {fresh[0].paymentMethod === "cod" ? "Cash on delivery" : "UPI"} · {fresh[0].pincode}
                </p>
              )}
            </div>
            {link && (
              <Link href={link.href} onClick={dismiss} className="grid min-h-11 shrink-0 place-items-center rounded-xl bg-white px-3 text-sm font-semibold text-ink-900">
                {link.label}
              </Link>
            )}
            <button type="button" onClick={dismiss} aria-label="Dismiss" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/10">
              <Icon name="close" className="size-4" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
