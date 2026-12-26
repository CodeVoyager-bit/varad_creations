import type { Metadata } from "next";
import { Suspense } from "react";
import { DeleteAccount, NameForm, PasswordForm } from "@/components/account-view";
import { PushSwitch } from "@/components/push-switch";
import { PageLoading } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { pushPublicKey } from "@/server/push";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

export default function SettingsPage() {
  return (
    <>
      <h1 className="mb-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink-900">Settings</h1>
      <Suspense fallback={<PageLoading />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const user = await requireUser("/account/settings");
  const pushKey = pushPublicKey();
  return (
    <div className="space-y-4">
      <NameForm user={{ name: user.name, phone: user.phoneNumber ?? "" }} />
      {pushKey && <PushSwitch pushKey={pushKey} />}
      <PasswordForm />
      {user.role === "customer" && <DeleteAccount />}
    </div>
  );
}
