import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { auth } from "./auth";
import type { Actor } from "@/server/core";
import { partnerBatches } from "@/server/delivery-access";

/** Admin sessions older than this must sign in again. */
const ADMIN_MAX_SESSION_AGE_MS = 12 * 3600_000;

export async function getSession() {
  await connection(); // per-request, never prerendered
  return auth.api.getSession({ headers: await headers() });
}

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;
export type SessionUser = Session["user"];

export const actorOf = (u: SessionUser): Actor => ({ id: u.id, role: u.role as Actor["role"], name: u.name });

export async function requireUser(next = "/account") {
  const s = await getSession();
  if (!s || s.user.disabled) redirect(`/login?next=${encodeURIComponent(next)}`);
  return s.user;
}

const tooOld = (s: Session) => Date.now() - new Date(s.session.createdAt).getTime() > ADMIN_MAX_SESSION_AGE_MS;

/** Same checks as requireAdmin for background requests, which can't follow a redirect to sign-in. */
export async function adminOrNull() {
  const s = await getSession();
  return s && !s.user.disabled && s.user.role === "admin" && !tooOld(s) ? s.user : null;
}

/** Where they were (src/proxy.ts), so an order opened from a notification comes back after signing in. */
const signIn = async (fallback: string, extra = "") => redirect(`/login?next=${encodeURIComponent((await headers()).get("x-at") ?? fallback)}${extra}`);

/** Every admin page and action goes through this. Hiding buttons is not authorization. */
export async function requireAdmin() {
  const s = await getSession();
  if (!s || s.user.disabled) return signIn("/admin");
  if (s.user.role !== "admin") redirect("/");
  if (tooOld(s)) {
    await auth.api.signOut({ headers: await headers() });
    return signIn("/admin", "&reason=expired");
  }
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
