import { ObjectId } from "mongodb";
import { C } from "@/lib/db";
import type { ReviewDoc } from "@/lib/types";
import { AppError, audit, type Actor } from "./core";

/** "Asha Patil" → "Asha P." */
export const publicName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${[...last][0].toUpperCase()}.` : first || "Customer";
};

/**
 * Only customers whose order containing the product was delivered can rate it, once per product
 * (a new rating replaces theirs). Every rating waits for the shop's approval before it shows.
 */
export async function submitReview(user: { id: string; name: string }, input: { orderId: string; productId: string; rating: number; text?: string }) {
  const rating = Math.round(input.rating);
  if (!(rating >= 1 && rating <= 5)) throw new AppError("Pick 1 to 5 stars.", "invalid");
  const text = input.text?.replace(/\s+/g, " ").trim().slice(0, 500) || undefined;
  if (!ObjectId.isValid(input.orderId) || !ObjectId.isValid(input.productId)) throw new AppError("Order not found.", "not_found");
  const productId = new ObjectId(input.productId);
  const o = await C.orders.findOne({ _id: new ObjectId(input.orderId), userId: user.id }, { projection: { status: 1, "items.productId": 1 } });
  if (!o) throw new AppError("Order not found.", "not_found");
  if (o.status !== "delivered") throw new AppError("You can rate items once your order has been delivered.", "not_delivered");
  if (!o.items.some((i) => i.productId.equals(productId))) throw new AppError("This product isn't in that order.", "not_in_order");
  await C.reviews.updateOne(
    { productId, userId: user.id },
    {
      $set: { orderId: o._id, name: publicName(user.name), rating: rating as ReviewDoc["rating"], status: "pending", createdAt: new Date(), ...(text ? { text } : {}) },
      $unset: { moderatedAt: "", moderatedBy: "", ...(text ? {} : { text: "" }) },
    },
    { upsert: true },
  );
}

/** `seenAt` is the review's timestamp as the admin saw it, so an edit made meanwhile isn't published unread. */
export async function moderateReview(actor: Actor, id: string, approve: boolean, seenAt?: string) {
  if (!ObjectId.isValid(id)) throw new AppError("Review not found.", "not_found");
  const r = await C.reviews.findOneAndUpdate(
    { _id: new ObjectId(id), ...(seenAt ? { createdAt: new Date(seenAt) } : {}) },
    { $set: { status: approve ? "approved" : "rejected", moderatedAt: new Date(), moderatedBy: actor.id } },
  );
  if (!r) throw new AppError("This review was changed after you opened the page. Reload and read it again.", "stale");
  await audit(actor, approve ? "review.approved" : "review.rejected", "review", id, `${r.rating}★ by ${r.name}`);
}
