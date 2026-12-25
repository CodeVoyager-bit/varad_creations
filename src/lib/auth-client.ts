"use client";
import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields, phoneNumberClient } from "better-auth/client/plugins";
import type { auth } from "./auth";
import { pushSubscription } from "./push-client";

export const authClient = createAuthClient({
  plugins: [phoneNumberClient(), inferAdditionalFields<typeof auth>()],
});

/** Signing out also stops new-order notifications on this device. */
export async function signOut() {
  await (await pushSubscription())?.unsubscribe().catch(() => {});
  await authClient.signOut();
}
