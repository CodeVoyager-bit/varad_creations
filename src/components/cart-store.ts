"use client";
import { useSyncExternalStore } from "react";

/**
 * The cart lives on the device so shoppers can browse and build it before signing in;
 * it survives registration and sign-in. Snapshots are for display only — every price,
 * stock level and coupon is re-checked on the server for the quote and at checkout.
 */
export interface CartLine {
  variantId: string;
  qty: number;
  name: string;
  brand: string;
  label: string;
  pricePaise: number;
  mrpPaise: number;
  image?: string;
  slug: string;
}
export interface CartState {
  lines: CartLine[];
  coupon?: string;
  pincode?: string;
  area?: string;
  /** idempotency key for placing exactly these lines; dropped whenever the lines change */
  orderKey?: string;
}

const KEY = "vc-cart-v1";
const EMPTY: CartState = { lines: [] };
let state: CartState = EMPTY;
let loaded = false;
const subs = new Set<() => void>();

/** Stored text can be old or damaged; a line that isn't whole would break every page that counts the cart. */
export function parseCart(raw: string | null): CartState {
  const c = raw && (JSON.parse(raw) as CartState | null);
  if (!c || !Array.isArray(c.lines)) return EMPTY;
  const whole = (l: CartLine | null) => !!l && [l.variantId, l.name, l.brand, l.label, l.slug].every((x) => typeof x === "string") && [l.pricePaise, l.mrpPaise].every(Number.isFinite) && Number.isInteger(l.qty) && l.qty > 0;
  return { ...c, lines: c.lines.filter(whole) };
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    state = parseCart(localStorage.getItem(KEY));
  } catch {
    /* private mode / blocked storage: cart stays in memory */
  }
}

function save(next: CartState) {
  if (next.lines !== state.lines) delete next.orderKey; // a changed cart is a new order
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  subs.forEach((f) => f());
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key && e.key !== KEY) return; // no key: everything was cleared
    loaded = false;
    load();
    subs.forEach((f) => f());
  });

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
const snapshot = () => {
  load();
  return state;
};

/** false during server render and hydration, so device-only lists don't flash an empty state */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);

export function useCart() {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

export const MAX_QTY = 24;

export const cart = {
  get: snapshot,
  setQty(line: Omit<CartLine, "qty">, qty: number) {
    const s = snapshot();
    const q = Math.max(0, Math.min(MAX_QTY, qty));
    const rest = s.lines.filter((l) => l.variantId !== line.variantId);
    const existing = s.lines.find((l) => l.variantId === line.variantId);
    if (!q) return save({ ...s, lines: rest });
    const updated = { ...(existing ?? line), ...line, qty: q };
    save({ ...s, lines: existing ? s.lines.map((l) => (l.variantId === line.variantId ? updated : l)) : [...s.lines, updated] });
  },
  remove(variantId: string) {
    const s = snapshot();
    save({ ...s, lines: s.lines.filter((l) => l.variantId !== variantId) });
  },
  setCoupon(code?: string) {
    save({ ...snapshot(), coupon: code?.trim().toUpperCase() || undefined });
  },
  setLocation(pincode: string, area?: string) {
    save({ ...snapshot(), pincode, area });
  },
  /** Retries and double taps reuse it, so only one order is created; a new cart gets a new one. */
  orderKey() {
    const s = snapshot();
    if (s.orderKey) return s.orderKey;
    const orderKey = crypto.randomUUID();
    save({ ...s, orderKey });
    return orderKey;
  },
  clear() {
    const s = snapshot();
    save({ lines: [], pincode: s.pincode, area: s.area });
  },
};

export const qtyOf = (s: CartState, variantId: string) => s.lines.find((l) => l.variantId === variantId)?.qty ?? 0;
export const countOf = (s: CartState) => s.lines.reduce((a, l) => a + l.qty, 0);
export const estimateOf = (s: CartState) => s.lines.reduce((a, l) => a + l.qty * l.pricePaise, 0);
