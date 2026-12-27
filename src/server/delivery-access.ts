import { ObjectId } from "mongodb";
import { C, type AuthUserDoc } from "@/lib/db";
import type { DeliveryBatchDoc } from "@/lib/types";

export const ACTIVE_BATCH = { $in: ["assigned", "in_progress"] as DeliveryBatchDoc["status"][] };

export function isTempAccessValid(u: Pick<AuthUserDoc, "role" | "partnerType" | "disabled" | "accessExpiresAt">, now: Date) {
  return u.role === "delivery" && u.partnerType === "temporary" && !u.disabled && !!u.accessExpiresAt && new Date(u.accessExpiresAt) > now;
}

/** Signs someone out everywhere, and stops new-order notifications to their devices. */
export async function endUserSessions(userId: string) {
  await C.pushDevices.deleteMany({ userId });
  await C.sessions.deleteMany({ userId: { $in: [userId, ...(ObjectId.isValid(userId) ? [new ObjectId(userId)] : [])] } });
}

export interface PartnerUser {
  id: string;
  role: string;
  partnerType?: string | null;
  activeBatchId?: string | null;
  accessExpiresAt?: Date | string | null;
  disabled?: boolean | null;
}

/**
 * The batches a delivery partner may see right now. Permanent partners: their active batches.
 * Temporary partners: exactly one batch, until it completes, is revoked, or access times out —
 * after which their sessions are ended.
 */
export async function partnerBatches(u: PartnerUser): Promise<DeliveryBatchDoc[] | null> {
  if (u.role !== "delivery" || u.disabled) return null;
  if (u.partnerType === "temporary") {
    const ok =
      isTempAccessValid({ role: u.role as "delivery", partnerType: "temporary", disabled: !!u.disabled, accessExpiresAt: u.accessExpiresAt ? new Date(u.accessExpiresAt) : null }, new Date()) &&
      !!u.activeBatchId &&
      ObjectId.isValid(u.activeBatchId);
    const b = ok ? await C.deliveryBatches.findOne({ _id: new ObjectId(u.activeBatchId!), partnerId: u.id, status: ACTIVE_BATCH }) : null;
    if (!b) {
      await endUserSessions(u.id);
      return null;
    }
    return [b];
  }
  return C.deliveryBatches.find({ partnerId: u.id, status: ACTIVE_BATCH }).sort({ createdAt: 1 }).toArray();
}
