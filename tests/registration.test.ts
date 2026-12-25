import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startRegistration } from "@/app/actions/auth";
import { auth } from "@/lib/auth";
import { C, client, db } from "@/lib/db";
import { createPhoneUser } from "@/server/users";

vi.mock("@/lib/request", () => ({ clientIp: async () => "203.0.113.7" }));
const send = vi.spyOn(auth.api, "sendPhoneNumberOTP").mockResolvedValue({ message: "" });

beforeAll(async () => {
  await db.dropDatabase();
  await createPhoneUser({ name: "Asha Patil", phone: "9800000001", password: "right-password", role: "customer" });
});
afterAll(() => client.close());

it("sign-up sends no code to a number that already has an account, and limits how often anyone can ask", async () => {
  expect(await startRegistration("98000 00001")).toMatchObject({ ok: false, exists: true });
  expect(send).not.toHaveBeenCalled();
  expect(await startRegistration("9800000002")).toEqual({ ok: true });
  expect(send).toHaveBeenCalledOnce();
  for (let i = 0; i < 4; i++) await startRegistration("9800000001");
  const seventh = await startRegistration("9800000001");
  expect(seventh).toMatchObject({ ok: false, error: expect.stringContaining("Too many attempts") });
  expect(seventh).not.toHaveProperty("exists");
  expect(await C.users.countDocuments()).toBe(1);
});
