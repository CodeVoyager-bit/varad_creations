import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth";
import { C, db, withTxn } from "@/lib/db";
import { AppError, audit, normalizePhone, randomToken } from "./core";

/** Phone accounts still need a unique email in Better Auth's schema; this one is never contacted. */
const placeholderEmail = (phone: string) => `${phone.replace("+", "")}@phone.varad.invalid`;

export async function createPhoneUser(i: {
  name: string;
  phone: string;
  password?: string;
  role: "customer" | "admin" | "delivery";
  partnerType?: "permanent" | "temporary";
  extra?: Record<string, unknown>;
}) {
  const phone = normalizePhone(i.phone);
  if (!phone) throw new AppError("Enter a valid 10-digit Indian mobile number.");
  if (await C.users.findOne({ phoneNumber: phone })) throw new AppError("An account with this phone number already exists.", "exists");
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser({
    email: placeholderEmail(phone),
    name: i.name.trim().slice(0, 80),
    emailVerified: false,
    phoneNumber: phone,
    phoneNumberVerified: true,
    role: i.role,
    partnerType: i.partnerType ?? null,
    disabled: false,
    ...i.extra,
  }, { method: "phone-number" });
  // accounts without a known password get a random one; the owner sets theirs via OTP reset
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(i.password ?? randomToken(24)),
  });
  return user;
}

/**
 * A customer deletes their own account. Orders, payments and requests about them stay, as the law asks of
 * the shop (and the page says so); sign-in, addresses, devices, waiting-list entries and general requests
 * go, and reviews stay up without a name. The number is free to register again.
 */
export async function deleteOwnAccount(user: { id: string; role?: string | null }, password: string) {
  if (user.role !== "customer") throw new AppError("This is a staff account. Ask another admin to remove your access.");
  const ctx = await auth.$context;
  const login = (await ctx.internalAdapter.findAccounts(user.id)).find((a) => a.providerId === "credential");
  if (!login?.password || !(await ctx.password.verify({ password, hash: login.password }))) throw new AppError("That password isn’t right.");
  await withTxn(async (s) => {
    const open = await C.orders.findOne(
      { userId: user.id, $or: [{ status: { $nin: ["delivered", "cancelled"] } }, { paymentStatus: { $in: ["refund_pending", "verification_pending"] } }] },
      { session: s, projection: { number: 1 } },
    );
    if (open) throw new AppError(`Order ${open.number} isn’t finished yet. You can delete your account once it is delivered, or cancelled and refunded.`);
    const mine = { userId: user.id };
    await C.addresses.deleteMany(mine, { session: s });
    await C.pushDevices.deleteMany(mine, { session: s });
    await C.restockRequests.deleteMany(mine, { session: s });
    await C.support.deleteMany({ ...mine, orderNumber: { $not: { $type: "string" } } }, { session: s });
    await C.reviews.updateMany(mine, { $set: { name: "Customer" } }, { session: s });
    const id = new ObjectId(user.id);
    for (const name of ["account", "session"]) await db.collection(name).deleteMany({ userId: { $in: [user.id, id] } }, { session: s });
    await C.users.deleteOne({ _id: id }, { session: s });
  });
  await audit({ id: user.id, role: "customer" }, "user.delete", "user", user.id, "Deleted by the customer");
}
