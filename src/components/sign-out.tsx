"use client";
import { signOut } from "@/lib/auth-client";

export function SignOutButton() {
  return (
    <button
      className="font-semibold text-burgundy-700"
      onClick={async () => {
        await signOut();
        window.location.replace("/login"); // a full load, so nothing private stays behind the Back button
      }}
    >
      Sign out
    </button>
  );
}
