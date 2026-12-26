"use client";
import { useSyncExternalStore } from "react";
import "./colour-test.css";

/**
 * TEST ONLY: a Red / Blue switch, for choosing the shop's colour. Customers never see it: it shows only in a
 * browser that has opened /?colour, until its × is pressed. To remove: this file, colour-test.css,
 * public/brand/test-red-*.svg and the "colour test" lines in src/app/layout.tsx.
 */
const root = () => document.documentElement;
const get = () => root().dataset.colour;
const listen = (f: () => void) => {
  addEventListener("colour", f);
  return () => removeEventListener("colour", f);
};
function choose(colour?: "red" | "blue") {
  if (colour) root().dataset.colour = colour;
  else delete root().dataset.colour;
  try {
    if (colour) localStorage.setItem("test-colour", colour);
    else localStorage.removeItem("test-colour");
  } catch {} // storage switched off: it still works until the page is loaded again
  dispatchEvent(new Event("colour"));
}

export function ColourTest() {
  const now = useSyncExternalStore(listen, get, () => undefined);
  if (!now) return null;
  return (
    <div role="group" aria-label="Test colours" className="no-print fixed bottom-[calc(8.5rem+var(--safe-bottom))] left-3 z-50 flex gap-1 lg:bottom-4 lg:left-1/2 lg:-translate-x-1/2 rounded-2xl bg-white p-1 text-sm font-semibold shadow-lg ring-1 ring-black/15">
      {(["red", "blue"] as const).map((c) => (
        <button key={c} type="button" aria-pressed={now === c} onClick={() => choose(c)} style={now === c ? { background: c === "red" ? "#861c30" : "#2f52a0" } : undefined} className="h-11 cursor-pointer rounded-xl px-4 capitalize text-ink-700 aria-pressed:text-white">
          {c}
        </button>
      ))}
      <button type="button" aria-label="Stop testing colours" onClick={() => choose()} className="size-11 cursor-pointer rounded-xl text-lg text-ink-500">
        ×
      </button>
    </div>
  );
}
