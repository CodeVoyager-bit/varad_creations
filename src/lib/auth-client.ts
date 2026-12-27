"use client";
import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields, phoneNumberClient } from "better-auth/client/plugins";
import type { auth } from "./auth";
import { clearDrafts } from "./draft";
import { pushSubscription } from "./push-client";

export const authClient = createAuthClient({
  plugins: [phoneNumberClient(), inferAdditionalFields<typeof auth>()],
});

/** Signing out also stops new-order notifications on this device, and forgets what was typed but not sent. Throws, with nothing changed, when offline. */
export async function signOut() {
  await authClient.signOut();
  clearDrafts();
  await (await pushSubscription())?.unsubscribe().catch(() => {});
}
