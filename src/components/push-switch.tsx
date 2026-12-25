"use client";
import { useEffect, useState, useTransition } from "react";
import { savePushDeviceA, testPushA } from "@/app/actions/customer";
import { pushSubscription } from "@/lib/push-client";
import { Button, Notice } from "./ui";

const FAILED = "That didn’t work. Check the connection and try again.";

const TEXT = {
  admin: {
    title: "When Admin is closed",
    on: "On. New orders reach this device even when Admin is closed or the screen is locked.",
    off: "Get a notification for every new order on this phone or computer.",
    iphone: "Open Varad from the Home Screen, sign in to Admin and turn this on there.",
  },
  customer: {
    title: "Order updates on this device",
    on: "On. We’ll tell you here when your order is confirmed, on its way and delivered.",
    off: "Get a notification when your order is confirmed, on its way and delivered.",
    iphone: "Open Varad from the Home Screen, sign in and turn this on there.",
  },
};

/**
 * Notifications on this phone or computer even when the site is closed. `pushKey` is the shop's public
 * VAPID key. `quiet` shows only the offer to turn them on, and nothing where that isn't possible.
 */
export function PushSwitch({ pushKey, admin, quiet, off }: { pushKey: string; admin?: boolean; quiet?: boolean; off?: string }) {
  const text = TEXT[admin ? "admin" : "customer"];
  const [state, setState] = useState<"checking" | "unsupported" | "blocked" | "off" | "on">("checking");
  const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    void (async () => {
      const sub = await pushSubscription();
      if (!live) return;
      setState(sub ? "on" : !("PushManager" in window) ? "unsupported" : Notification.permission === "denied" ? "blocked" : "off");
      // saved again on every visit: the browser may have renewed it, or someone else may be signed in now
      if (sub) await savePushDeviceA(sub.toJSON()).catch(() => {});
    })();
    return () => {
      live = false;
    };
  }, []);

  const turnOn = () =>
    start(async () => {
      setNote(null);
      try {
        const answer = await Notification.requestPermission(); // first, while the tap still counts
        if (answer !== "granted") {
          setState(answer === "denied" ? "blocked" : "off");
          return setNote(answer === "denied" ? null : { tone: "bad", text: "Tap Turn on again and choose Allow." });
        }
        await navigator.serviceWorker.register("/sw.js");
        const { pushManager } = await navigator.serviceWorker.ready;
        await (await pushManager.getSubscription())?.unsubscribe(); // it may have been made with an older key
        const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey });
        const r = await savePushDeviceA(sub.toJSON());
        if (!r.ok) {
          await sub.unsubscribe();
          return setNote({ tone: "bad", text: r.error });
        }
        setState("on");
        const test = await testPushA(sub.endpoint);
        setNote(test.ok ? { tone: "good", text: "On. A test notification should appear in a few seconds." } : { tone: "bad", text: test.error });
      } catch {
        setNote({ tone: "bad", text: FAILED });
      }
    });
  const turnOff = () =>
    start(async () => {
      // enough on its own: the push service then tells the shop's server that this device is gone
      await (await pushSubscription())?.unsubscribe();
      setState("off");
      setNote(null);
    });
  const test = () =>
    start(async () => {
      const r = await testPushA((await pushSubscription())?.endpoint ?? "").catch(() => ({ ok: false as const, error: FAILED }));
      setNote(r.ok ? { tone: "good", text: "Sent. It should appear in a few seconds." } : { tone: "bad", text: r.error });
    });

  if (quiet && state !== "off" && !note) return null;
  return (
    <section aria-labelledby="push-title" className="space-y-2 rounded-2xl bg-white p-4 text-sm text-ink-700">
      <h2 id="push-title" className="text-base font-semibold text-ink-900">
        {text.title}
      </h2>
      {state === "on" && <p>{text.on}</p>}
      {state === "off" && <p>{off ?? text.off}</p>}
      {state === "blocked" && <p className="text-saffron-700">Notifications are blocked for this site. Allow them in the browser’s site settings, then open this page again.</p>}
      {state === "unsupported" && <p>This browser can’t show them. On an iPhone or iPad, tap Share, then Add to Home Screen (on newer iPhones: Safari’s menu, Share, View More). {text.iphone}</p>}
      {(state === "off" || state === "on") && (
        <div className="flex flex-wrap gap-2">
          {state === "off" ? (
            <Button type="button" onClick={turnOn} disabled={pending}>
              {pending ? "Turning on…" : "Turn on notifications"}
            </Button>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={test} disabled={pending}>
                Send a test
              </Button>
              <Button type="button" variant="ghost" onClick={turnOff} disabled={pending}>
                Turn off
              </Button>
            </>
          )}
        </div>
      )}
      <div aria-live="polite">{note && <Notice tone={note.tone}>{note.text}</Notice>}</div>
    </section>
  );
}
