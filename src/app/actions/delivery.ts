"use server";
import { updateTag } from "next/cache";
import { after } from "next/server";
import { toPaise } from "@/lib/money";
import { requirePartner } from "@/lib/session";
import { AppError, rateLimit } from "@/server/core";
import { markDelivered, markFailed, pickUpBatch, resendDeliveryCode, sendDeliveryCodes } from "@/server/delivery";
import { startHandover } from "@/server/partner-cash";
import { pushOrderUpdate } from "@/server/push";
import { TAGS } from "@/server/storefront";

type R = { ok: true } | { ok: false; error: string };

/** Partner scope is re-derived from the session on every call; nothing from the client is trusted. */
async function run(fn: (u: Awaited<ReturnType<typeof requirePartner>>["user"]) => Promise<void>): Promise<R> {
  const { user } = await requirePartner();
  try {
    await fn(user);
    return { ok: true };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: e.message };
    if (e instanceof Error && /Invalid amount/.test(e.message)) return { ok: false, error: "Enter the amount in rupees." };
    console.error("[delivery action]", (e as Error)?.message);
    return { ok: false, error: "Couldn't save. Check your connection and try again." };
  }
}

const actor = (u: { id: string; name: string }) => ({ id: u.id, role: "delivery" as const, name: u.name });

export async function startBatch(batchId: string) {
  return run(async (u) => {
    const ids = await pickUpBatch(u, batchId);
    after(() => Promise.all([pushOrderUpdate("out_for_delivery", ...ids), sendDeliveryCodes(ids)]));
  });
}

export async function sendCodeAgain(orderId: string) {
  return run((u) => resendDeliveryCode(u, orderId));
}

const photo = (fd: FormData) => {
  const f = fd.get("photo");
  return f instanceof File && f.size ? f : undefined;
};

export async function handOverCash() {
  return run(async (u) => void (await startHandover(actor(u))));
}

export async function deliver(orderId: string, fd: FormData) {
  return run(async (u) => {
    const method = String(fd.get("method") ?? "");
    const amount = String(fd.get("amount") ?? "");
    // enough for typing slips, far too few to guess the customer's code
    if (!(await rateLimit(`deliver:${u.id}:${orderId}`, 12, 3600))) throw new AppError("Too many tries. Please call the shop.");
    await markDelivered(actor(u), u, orderId, {
      confirm: fd.get("confirm") === "on",
      code: String(fd.get("code") ?? ""),
      withoutCode: fd.get("withoutCode") === "on",
      note: String(fd.get("note") ?? "") || undefined,
      photo: photo(fd),
      cod: method ? { method: method === "upi" ? "upi" : "cash", amountPaise: toPaise(amount), reference: String(fd.get("reference") ?? "") || undefined } : undefined,
    });
    updateTag(TAGS.catalog);
    after(() => pushOrderUpdate("delivered", orderId));
  });
}

export async function failDelivery(orderId: string, fd: FormData) {
  return run(async (u) => {
    await markFailed(actor(u), u, orderId, String(fd.get("reason") ?? ""), String(fd.get("note") ?? "") || undefined, photo(fd));
    after(() => pushOrderUpdate("missed", orderId));
  });
}
