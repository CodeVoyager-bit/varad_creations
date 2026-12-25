"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** After this long, say so and offer another try; after RETRY_MS, load the page afresh once. */
const SLOW_MS = 5000;
const RETRY_MS = 12_000;

/** By itself only once per address a minute, so a page that stays slow never reloads for ever. */
function retryOnce(href: string) {
  const net = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "";
  if (!navigator.onLine || net.endsWith("2g")) return; // coming slowly, not stuck: starting over would be slower still
  const key = `retried:${new URL(href, location.href).pathname}`;
  try {
    if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return;
  }
  location.assign(href);
}

const Slow = ({ href, className }: { href: string; className?: string }) => (
  <div role="status" className={className}>
    <div className="flex items-center gap-3 rounded-2xl bg-white p-3 pl-4 text-sm text-ink-700 shadow-lg ring-1 ring-black/5">
      <span className="flex-1">Taking longer than usual.</span>
      <button type="button" onClick={() => location.assign(href)} className="h-11 cursor-pointer rounded-xl bg-burgundy-600 px-4 font-semibold text-white">
        Try again
      </button>
    </div>
  </div>
);

/** In the loading sketch (ui.tsx PageLoading), where the address is already the new page's. */
export function StillLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = [setTimeout(() => setSlow(true), SLOW_MS), setTimeout(() => retryOnce(location.href), RETRY_MS)];
    return () => t.forEach(clearTimeout);
  }, []);
  return slow ? <Slow href={location.href} /> : null;
}

/**
 * A thin bar the moment a link is tapped, until the new page is there: on a slow connection people
 * otherwise tap again or give up. A page that doesn't come gets "Try again".
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const here = search ? `${path}?${search}` : path;
  const bar = useRef<HTMLDivElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // the page a tap waits for, and the address it was tapped on: shown only while that one is up
  const [stuck, setStuck] = useState<{ href: string; on: string } | null>(null);

  useEffect(() => {
    timers.current.forEach(clearTimeout);
    if (bar.current?.dataset.state === "loading") bar.current.dataset.state = "done";
    // Back with a pop-up open keeps it open on the hidden page, which would block every tap on this one
    document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((d) => d.getClientRects().length || d.close());
  }, [here]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // links the app fetches itself have already stopped the browser; the browser shows its own progress for the rest
      if (!e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]");
      const el = bar.current;
      if (!el || !(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self")) return;
      const url = new URL(a.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      el.dataset.state = "";
      void el.offsetWidth; // starts again when a second link is tapped midway
      el.dataset.state = "loading";
      timers.current.forEach(clearTimeout);
      setStuck(null);
      const on = location.pathname + location.search;
      timers.current = [setTimeout(() => setStuck({ href: url.href, on }), SLOW_MS), setTimeout(() => retryOnce(url.href), RETRY_MS)];
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <>
      <div ref={bar} className="nav-progress no-print" aria-hidden />
      {stuck?.on === here && <Slow href={stuck.href} className="no-print fixed inset-x-3 bottom-[calc(5.5rem+var(--safe-bottom))] z-50 mx-auto max-w-sm" />}
    </>
  );
}
