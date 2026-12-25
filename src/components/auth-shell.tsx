import Link from "next/link";
import { getSettings } from "@/server/storefront";
import { RoundLogo } from "./logo";

/** Sign in, sign up and reset: on wide screens the logo sits beside the form and the card fills the first screen; on phones only the form. */
export async function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  const s = await getSettings();
  return (
    // 8.5rem: the header and the space <main> leaves at the bottom, which pt-16 matches so the card is in the middle
    <div className="mx-auto grid max-w-md content-center px-4 py-6 md:min-h-[calc(100svh-8.5rem)] md:max-w-4xl md:pb-0 md:pt-16">
      <div className="overflow-hidden rounded-[1.75rem] bg-white shadow-[var(--shadow-card)] ring-1 ring-cream-300/70 md:grid md:grid-cols-2">
        <div className="hidden flex-col items-center justify-center gap-5 bg-[#eef3fb] p-10 text-center md:flex">
          {s.logoUrl ? <p className="font-display text-3xl font-bold text-ink-900">{s.businessName}</p> : <RoundLogo name="" className="size-64" />}
          <p className="text-balance text-ink-700">{s.tagline}.</p>
        </div>
        <div className="p-6 md:p-10">
          <h1 className="font-display text-2xl font-semibold text-ink-900">{title}</h1>
          {subtitle && <p className="mb-5 mt-1 text-sm text-ink-500">{subtitle}</p>}
          {children}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-ink-500">
        By continuing you agree to our{" "}
        <Link href="/terms" className="underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy-policy" className="underline">
          Privacy policy
        </Link>
        .
      </p>
    </div>
  );
}
