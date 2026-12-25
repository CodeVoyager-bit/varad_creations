"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { cx, Icon, inputClass, Spinner } from "./ui";

/**
 * A list's search box (and dropdowns, as children): the list answers a moment after typing stops, at once for a
 * dropdown, and Enter still works. The address holds the search, so Back, refresh and a shared link agree.
 */
export function LiveSearch({ placeholder, label, keep, children }: { placeholder: string; label: string; keep?: Record<string, string>; children?: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const q = useSearchParams().get("q") ?? "";
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [pending, start] = useTransition();
  const go = () => {
    clearTimeout(timer.current);
    const next = new URLSearchParams();
    for (const [k, v] of new FormData(form.current!)) if (typeof v === "string" && v.trim()) next.set(k, v.trim());
    if (next.toString() !== location.search.slice(1)) start(() => router.replace(`${path}?${next}`, { scroll: false }));
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // the address changed another way (Back, a tab): the box follows, unless it is being typed in
  useEffect(() => {
    if (box.current && box.current !== document.activeElement) box.current.value = q;
  }, [q]);
  return (
    <search>
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        onChange={(e) => {
          clearTimeout(timer.current);
          timer.current = setTimeout(go, e.target instanceof HTMLSelectElement ? 0 : 300);
        }}
        className="flex flex-wrap gap-2"
      >
        {Object.entries(keep ?? {}).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <span className="relative min-w-52 flex-1">
          <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-5 text-ink-500" />
          <input ref={box} name="q" type="search" defaultValue={q} placeholder={placeholder} aria-label={label} autoComplete="off" enterKeyHint="search" className={cx(inputClass, "pl-10 pr-10")} />
          {pending && <span className="absolute inset-y-0 right-9 my-auto h-4"><Spinner className="size-4 text-burgundy-600" /></span>}
        </span>
        {children}
      </form>
    </search>
  );
}
