import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { auth } from "./auth";
import type { Actor } from "@/server/core";
import { partnerBatches } from "@/server/delivery-access";

export async function getSession() {
  await connection(); // per-request, never prerendered
  return auth.api.getSession({ headers: await headers() });
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSession>>>["user"];

export const actorOf = (u: SessionUser): Actor => ({ id: u.id, role: u.role as Actor["role"], name: u.name });

export async function requireUser(next = "/account") {
  const s = await getSession();
  if (!s || s.user.disabled) redirect(`/login?next=${encodeURIComponent(next)}`);
  return s.user;
}

/** Same checks as requireAdmin for background requests, which can't follow a redirect to sign-in. */
export async function adminOrNull() {
  const s = await getSession();
  return s && !s.user.disabled && s.user.role === "admin" ? s.user : null;
}

/** Where they were (src/proxy.ts), so an order opened from a notification comes back after signing in. */
const signIn = async (fallback: string) => redirect(`/login?next=${encodeURIComponent((await headers()).get("x-at") ?? fallback)}`);

/** Every admin page and action goes through this. Hiding buttons is not authorization. */
export async function requireAdmin() {
  const s = await getSession();
  if (!s || s.user.disabled) return signIn("/admin");
  if (s.user.role !== "admin") redirect("/");
  return s.user;
}

export async function requirePartner() {
  const s = await getSession();
  // a cookie without a live session = access ended (batch done, revoked or timed out)
  if (!s) redirect(getSessionCookie(await headers()) ? "/delivery/ended" : "/login?next=/delivery");
  const batches = await partnerBatches(s.user);
  if (!batches) redirect(s.user.role === "delivery" ? "/delivery/ended" : "/");
  return { user: s.user, batches };
}
