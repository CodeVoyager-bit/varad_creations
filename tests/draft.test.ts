import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clearDrafts, draftsBelongTo, justTyped, loadDraft, saveDraft } from "@/lib/draft";

// only what the store needs of the browser; keys are own properties there too
class Storage {
  getItem(k: string) {
    return (this as Record<string, unknown>)[k] ?? null;
  }
  setItem(k: string, v: string) {
    (this as Record<string, unknown>)[k] = String(v);
  }
  removeItem(k: string) {
    delete (this as Record<string, unknown>)[k];
  }
}
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z") });
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", new Storage());
});
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

test("a draft is kept for its time, and a panel only opens by itself soon after typing", () => {
  saveDraft("settings", { a: 1 });
  saveDraft("login", "98", 15);
  expect(loadDraft("settings")).toEqual({ a: 1 });
  expect(justTyped("settings")).toBe(true);
  later(31);
  expect(loadDraft("login")).toBeNull();
  expect(justTyped("settings")).toBe(false);
  expect(loadDraft("settings")).toEqual({ a: 1 });
  clearDrafts(true);
  expect(Object.keys(localStorage)).toEqual(["vc-draft:settings"]);
  later(7 * 24 * 60);
  expect(loadDraft("settings")).toBeNull();
});

test("sending removes it; somebody else signing in removes everything typed, but not the cart", () => {
  localStorage.setItem("vc-cart-v1", "{}");
  saveDraft("note", "x");
  saveDraft("note", null);
  expect(loadDraft("note")).toBeNull();
  draftsBelongTo("asha");
  saveDraft("address:new", { flat: "4" });
  draftsBelongTo("asha"); // her session ran out while she was typing
  expect(loadDraft("address:new")).toEqual({ flat: "4" });
  draftsBelongTo("ravi");
  expect(loadDraft("address:new")).toBeNull();
  expect(localStorage.getItem("vc-cart-v1")).toBe("{}");
});

test("blocked storage and damaged drafts don't break a form", () => {
  localStorage.setItem("vc-draft:note", "{not json");
  expect(loadDraft("note")).toBeNull();
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } });
  saveDraft("note", "x");
  expect(loadDraft("note")).toBeNull();
  expect(justTyped("note")).toBe(false);
});
