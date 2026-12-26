"use client";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

/**
 * What someone typed but hasn't sent yet, kept on their own device so a refresh doesn't lose it.
 * Never kept: passwords, codes, files and "I confirm" boxes. A draft goes when its form is sent,
 * when it is too old, on signing out, and when somebody else signs in on the device.
 */
const PREFIX = "vc-draft:";
const OWNER = "vc-draft-owner";
const WEEK = 7 * 24 * 60; // minutes
const JUST_NOW = 30; // minutes

type Stored = { at: number; until: number; data: unknown };

function read(key: string): Stored | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? "null") as Stored | null;
    return d && d.until > Date.now() ? d : null;
  } catch {
    return null; // blocked storage, or not ours
  }
}

export const loadDraft = <T>(id: string) => (read(PREFIX + id)?.data ?? null) as T | null;

export function saveDraft(id: string, data: unknown, minutes = WEEK) {
  try {
    if (data == null) localStorage.removeItem(PREFIX + id);
    else localStorage.setItem(PREFIX + id, JSON.stringify({ at: Date.now(), until: Date.now() + minutes * 60_000, data }));
  } catch {
    /* blocked or full storage: the form works as before, without the safety net */
  }
}

/** All of them, or only those that are too old. */
export function clearDrafts(onlyOld = false) {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && !(onlyOld && read(key))) localStorage.removeItem(key);
  } catch {}
}

/** Called on signing in: a session that ran out while typing gives the text back, but only to the same person. */
export function draftsBelongTo(userId: string) {
  try {
    if (localStorage.getItem(OWNER) !== userId) clearDrafts();
    localStorage.setItem(OWNER, userId);
  } catch {}
}

/** Something was typed here minutes ago, so this is a refresh: a closed panel should open again by itself. */
export const justTyped = (id: string) => typeof window !== "undefined" && (read(PREFIX + id)?.at ?? 0) > Date.now() - JUST_NOW * 60_000;

const never = () => () => {};
/** The first of these drafts that was just typed; undefined while the page is being hydrated. */
export const useJustTyped = (ids: (string | undefined)[]) => useSyncExternalStore(never, () => ids.find((id) => id && justTyped(id)), () => undefined);

/** For a form whose fields live in React state. `saved` is what the fields hold when nothing has been typed. */
export function useDraft<T>(id: string, value: T, set: (v: T) => void, saved: T, minutes?: number) {
  const now = JSON.stringify(value);
  const was = JSON.stringify(saved);
  const looked = useRef("");
  const sent = useRef("");
  const [kept, setKept] = useState(false);
  const put = useEffectEvent((v: T) => {
    set(v);
    setKept(true);
  });
  useEffect(() => {
    if (looked.current !== id) {
      looked.current = id;
      const d = loadDraft<{ now: string; was: string }>(id);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't know it, so it is only there after the first draw
      if (d && d.was === was && now === was) return put(JSON.parse(d.now) as T); // which runs this again
    }
    saveDraft(id, now === was || now === sent.current ? null : { now, was }, minutes);
  }, [id, now, was, minutes]);
  const done = () => {
    sent.current = now;
    saveDraft(id, null);
    setKept(false);
  };
  return { kept, done, startOver: () => (done(), set(saved)) };
}

type FormField = { el: HTMLElement; now: string; was: string; put: (v: string) => void };

/** A plain form's fields: what is in them now, and what the server put there. */
function fieldsOf(form: HTMLFormElement) {
  const out = new Map<string, FormField>();
  for (const el of form.elements) {
    if (el instanceof HTMLSelectElement) {
      const options = [...el.options];
      if (el.name) out.set(el.name, { el, now: el.value, was: (options.find((o) => o.defaultSelected) ?? options[0])?.value ?? "", put: (v) => options.some((o) => o.value === v) && (el.value = v) });
    } else if (el instanceof HTMLTextAreaElement) {
      const lf = (s: string) => s.replace(/\r\n?/g, "\n"); // forms send CRLF, so that is how it comes back
      if (el.name) out.set(el.name, { el, now: lf(el.value), was: lf(el.defaultValue), put: (v) => (el.value = v) });
    } else if (el instanceof HTMLInputElement) {
      const { name, type, value } = el;
      if (!name || ["hidden", "password", "file", "submit", "button", "image", "reset"].includes(type)) continue;
      if (/password/i.test(name) || "private" in el.dataset) continue;
      if (type === "checkbox") {
        if (el.required) continue; // "I confirm": has to be ticked again
        // click, not .checked, so that React hears about it too
        out.set(`${name}=${value}`, { el, now: el.checked ? "1" : "", was: el.defaultChecked ? "1" : "", put: (v) => el.checked !== (v === "1") && el.click() });
      } else if (type === "radio") {
        const group = out.get(name) ?? { el, now: "", was: "", put: () => {} };
        const others = group.put;
        out.set(name, { el, now: el.checked ? value : group.now, was: el.defaultChecked ? value : group.was, put: (v) => (v === value ? el.click() : others(v)) });
      } else out.set(name, { el, now: value, was: el.defaultValue, put: (v) => (el.value = v) });
    }
  }
  return out;
}

/** What each form last sent. */
const sentBy = new WeakMap<HTMLFormElement, Map<string, string>>();

/** For a plain form: put `ref` on it and call `done()` once it has been sent. Without an id it does nothing. */
export function useFormDraft(id?: string) {
  const [form, ref] = useState<HTMLFormElement | null>(null);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    if (!form || !id) return;
    const old = loadDraft<Record<string, [now: string, was: string]>>(id);
    const fill = () => {
      let filled = false;
      for (const [name, f] of fieldsOf(form)) {
        const [now, was] = old?.[name] ?? [];
        // not over what is already being typed, nor over a value that was saved differently since
        if (now === undefined || f.was !== was || f.now !== f.was) continue;
        f.put(now);
        filled = true;
        for (let d = f.el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
      }
      return filled;
    };
    const save = () => {
      const typed = [...fieldsOf(form)].filter(([name, f]) => f.now !== f.was && f.now !== sentBy.get(form)?.get(name));
      saveDraft(id, typed.length ? Object.fromEntries(typed.map(([name, f]) => [name, [f.now, f.was]])) : null);
    };
    const soon = () => setTimeout(() => form.isConnected && save()); // once React has drawn what a tap changed
    let timer = setTimeout(() => {
      const first = fill();
      timer = setTimeout(() => {
        // again, because some fields only appear once another one is chosen
        if (fill() || first) setKept(true);
        save(); // what was typed before the page was ready
        form.addEventListener("input", soon);
        form.addEventListener("click", soon); // one-tap suggestions and "clear" send no input event
      });
    });
    return () => {
      clearTimeout(timer);
      form.removeEventListener("input", soon);
      form.removeEventListener("click", soon);
    };
  }, [form, id]);
  const done = () => {
    // the server may write it differently ("60" becomes "60.00"): what was sent is not a draft
    if (form) sentBy.set(form, new Map([...fieldsOf(form)].map(([name, f]) => [name, f.now])));
    if (id) saveDraft(id, null);
    setKept(false);
  };
  return { ref, kept, done, startOver: () => (form?.reset(), done()) };
}
