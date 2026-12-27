"use client";
import { leave } from "./account-nav";

export function SignOutButton() {
  return (
    <button type="button" className="font-semibold text-burgundy-700" onClick={() => leave("/login")}>
      Sign out
    </button>
  );
}
