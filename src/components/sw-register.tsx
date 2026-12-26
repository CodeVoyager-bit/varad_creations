"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { clearDrafts } from "@/lib/draft";

/** Away for less than this (a look at another app, choosing a photo): the page is left as it is. */
const AWAY_MS = 60_000;

export function SwRegister() {
  const router = useRouter();
  useEffect(() => {
    clearDrafts(true);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  // An app left open would go on showing the version it was opened with. On coming back, a refresh brings today's
  // prices and stock, and when the shop was updated meanwhile Next sees another build and loads the whole page anew.
  useEffect(() => {
    let left = Date.now();
    const onChange = async () => {
      if (document.visibilityState === "hidden") return void (left = Date.now());
      const el = document.activeElement;
      if (Date.now() - left < AWAY_MS || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      // a phone that has just woken up may not be online yet, and a refresh would then end on the offline page
      for (let i = 0; i < 3; i++) {
        if (await fetch("/api/health", { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false)) return router.refresh();
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);
  return null;
}
