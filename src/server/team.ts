import { ObjectId } from "mongodb";
import { C, type AuthUserDoc } from "@/lib/db";
import { rupees } from "@/lib/money";
import type { Role } from "@/lib/types";
import { AppError, audit, normalizePhone, type Actor } from "./core";
import { revokeBatch } from "./delivery";
import { endUserSessions } from "./delivery-access";
import { partnerRecords } from "./partner-cash";
import { createPhoneUser } from "./users";

/** Everyone is a customer of the shop; at most one of these is added on top. */
export type TeamRole = "delivery" | "admin";
export const ROLE_NAME: Record<Role, string> = { customer: "a customer", delivery: "a delivery partner", admin: "an admin" };

/** Batches they haven't set off with go back to the dispatch queue for someone else. */
async function releaseDeliveries(actor: Actor, u: AuthUserDoc) {
  const waiting = await C.deliveryBatches.find({ partnerId: u._id.toHexString(), status: "assigned" }).toArray();
  for (const b of waiting) await revokeBatch(actor, b._id.toHexString(), `${u.name} no longer delivers`);
}

/**
 * Gives an existing account a role, or takes it away ("customer"), and signs them out so it applies.
 * Nobody can change their own role, so one admin always remains.
 */
export async function setTeamRole(actor: Actor, userId: string, role: Role) {
  if (userId === actor.id) throw new AppError("You can't change your own role. Ask another admin.");
  const u = ObjectId.isValid(userId) ? await C.users.findOne({ _id: new ObjectId(userId) }) : null;
  if (!u) throw new AppError("Account not found.");
  // a one-day partner can be made a regular one
  if (u.role === role && !(role === "delivery" && u.partnerType === "temporary")) throw new AppError(`${u.name} is already ${ROLE_NAME[role]}.`);
  if (u.disabled && role !== "customer") throw new AppError("That account is paused. Let them sign in again first.");
  if (u.role === "delivery") {
    const r = (await partnerRecords([userId])).get(userId)!;
    if (r.outNow) throw new AppError(`${u.name} has ${r.outNow} ${r.outNow === 1 ? "order" : "orders"} out for delivery. Mark ${r.outNow === 1 ? "it" : "them"} delivered or unsuccessful first.`);
    const open = r.cashPaise + r.toCountPaise + r.upiPaise;
    if (role !== "delivery" && (open || r.differences)) throw new AppError(`${u.name} still has ${open ? `${rupees(open)} of collections` : "a cash difference"} to settle with the shop. Settle it first.`);
    await releaseDeliveries(actor, u);
  }
  const done = await C.users.updateOne(
    { _id: u._id, role: u.role },
    { $set: { role, partnerType: role === "delivery" ? "permanent" : null, accessExpiresAt: null, activeBatchId: null, updatedAt: new Date() } },
  );
  if (!done.matchedCount) throw new AppError("This account was just changed by someone else. Refresh and try again.", "conflict");
  await endUserSessions(userId);
  await audit(actor, "team.role", "user", userId, `${u.name}: ${u.role} → ${role}`);
  return { name: u.name };
}

/**
 * Adds someone by mobile number. A number that already has an account keeps its name and password and
 * just gets the role; otherwise an account is made. Without a temporary password the new person sets
 * their own with "Forgot password".
 */
export async function addTeamMember(actor: Actor, i: { name: string; phone: string; role: TeamRole; password?: string }) {
  const phone = normalizePhone(i.phone);
  if (!phone) throw new AppError("Enter a valid 10-digit Indian mobile number.");
  const u = await C.users.findOne({ phoneNumber: phone });
  if (u) return { ...(await setTeamRole(actor, u._id.toHexString(), i.role)), existing: true };
  if (i.name.trim().length < 2) throw new AppError("Enter their name.");
  const min = i.role === "admin" ? 12 : 8;
  if (i.password && (i.password.length < min || i.password.length > 128)) throw new AppError(`The temporary password needs at least ${min} characters.`);
  const created = await createPhoneUser({ name: i.name, phone, password: i.password, role: i.role, partnerType: i.role === "delivery" ? "permanent" : undefined });
  await audit(actor, "team.create", "user", created.id, `${created.name} (${i.role})`);
  return { name: created.name, existing: false };
}

export async function setUserDisabled(actor: Actor, userId: string, disabled: boolean) {
  if (userId === actor.id) throw new AppError("You can't pause your own account. Ask another admin.");
  const u = ObjectId.isValid(userId) ? await C.users.findOne({ _id: new ObjectId(userId) }) : null;
  if (!u) throw new AppError("User not found.");
  await C.users.updateOne({ _id: u._id }, { $set: { disabled, updatedAt: new Date() } });
  if (disabled) {
    await endUserSessions(userId);
    if (u.role === "delivery") await releaseDeliveries(actor, u); // a round already started stays theirs until it is sorted out
  }
  await audit(actor, disabled ? "user.disable" : "user.enable", "user", userId, u.name);
}
