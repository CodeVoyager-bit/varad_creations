"use client";
import { useRouter } from "next/navigation";
import { signOut } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      className="font-semibold text-burgundy-700"
      onClick={async () => {
        await signOut();
        router.replace("/login");
      }}
    >
      Sign out
    </button>
  );
}
