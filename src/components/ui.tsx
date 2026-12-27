import Link from "next/link";
import type { ComponentProps, FormEvent, ReactNode } from "react";
import type { Tone } from "@/lib/order-rules";
import { StillLoading } from "./nav-progress";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * Submit handler for forms that call a server action. Use it instead of <form action={fn}>:
 * React 19 resets such a form after every submit, success or not, which threw away typed
 * input and snapped dropdowns back to their old value.
 */
export const onFormSubmit = (fn: (fd: FormData, form: HTMLFormElement) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const form = e.currentTarget;
  fn(new FormData(form, (e.nativeEvent as SubmitEvent).submitter), form);
};

/** For `.catch()` on a server action: a dropped connection keeps the person on the form with a message instead of the error page. */
export function offline(e: unknown): { ok: false; error: string } {
  if (e instanceof TypeError || !navigator.onLine) return { ok: false, error: "No connection. Check your internet and try again." };
  throw e; // redirects (signed out, access ended) and real errors
}

const btnBase =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl font-semibold transition-[transform,background-color,color,border-color] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 select-none";
const btnVariants = {
  primary: "bg-burgundy-600 text-white hover:bg-burgundy-700 active:bg-burgundy-800",
  secondary: "border border-burgundy-600/30 bg-white text-burgundy-700 hover:bg-burgundy-50",
  ghost: "text-burgundy-700 hover:bg-burgundy-50",
  dark: "bg-ink-900 text-white hover:bg-ink-700",
  saffron: "bg-saffron-400 text-ink-900 hover:bg-saffron-500",
  danger: "bg-danger-600 text-white hover:brightness-95",
  success: "bg-leaf-600 text-white hover:bg-leaf-700",
};
const btnSizes = { sm: "h-11 px-3.5 text-sm md:h-9 md:px-3", md: "h-11 px-4 text-[15px]", lg: "h-12 px-5 text-base" };

export type ButtonProps = ComponentProps<"button"> & { variant?: keyof typeof btnVariants; size?: keyof typeof btnSizes; block?: boolean };

export function Button({ variant = "primary", size = "md", block, className, ...p }: ButtonProps) {
  return <button {...p} className={cx(btnBase, btnVariants[variant], btnSizes[size], block && "w-full", className)} />;
}

export function ButtonLink({ variant = "primary", size = "md", block, className, ...p }: ComponentProps<typeof Link> & Omit<ButtonProps, keyof ComponentProps<"button">>) {
  return <Link {...p} className={cx(btnBase, btnVariants[variant], btnSizes[size], block && "w-full", className)} />;
}

const toneClass: Record<Tone, string> = {
  neutral: "bg-cream-200 text-ink-700",
  warn: "bg-saffron-100 text-saffron-700",
  good: "bg-leaf-100 text-leaf-700",
  bad: "bg-danger-50 text-danger-600",
  info: "bg-info-50 text-info-700",
};

/** The first letter of a name, in place of a photo. */
export const Avatar = ({ name, className = "size-11 text-lg" }: { name: string; className?: string }) => (
  <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-full bg-burgundy-600 font-display font-extrabold text-white", className)}>
    {name.trim()[0]?.toUpperCase()}
  </span>
);

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap", toneClass[tone], className)}>{children}</span>;
}

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div {...p} className={cx("rounded-[var(--radius-card)] bg-white shadow-[var(--shadow-card)]", className)} />;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-sm font-medium text-ink-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-ink-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-danger-600">{error}</span>}
    </label>
  );
}

export const inputClass =
  // 16px text: smaller inputs make iOS Safari zoom the page on focus
  "w-full rounded-xl border border-cream-300 bg-white px-3 h-11 text-base text-ink-900 placeholder:text-ink-500 focus:border-burgundy-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy-500/25 disabled:bg-cream-100";

export function Input(p: ComponentProps<"input">) {
  return <input {...p} className={cx(inputClass, p.className)} />;
}
export function Select(p: ComponentProps<"select">) {
  return <select {...p} className={cx(inputClass, "pr-8", p.className)} />;
}
/** Tap-to-choose instead of a dropdown: every option is visible and one tap away. */
export function Choice({ label, name, options, defaultValue, required, hint, className }: { label: string; name: string; options: readonly (readonly [string, string])[]; defaultValue?: string; required?: boolean; hint?: ReactNode; className?: string }) {
  const picked = defaultValue ?? options[0]?.[0]; // like a <select>, the first option unless told otherwise
  return (
    <fieldset className={cx("min-w-0", className)}>
      <legend className="mb-1 block text-sm font-medium text-ink-700">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([value, text]) => (
          <label key={value} className="max-w-full cursor-pointer">
            <input type="radio" name={name} value={value} defaultChecked={value === picked} required={required} className="peer sr-only" />
            <span className="flex min-h-11 wrap-anywhere items-center rounded-xl border border-cream-300 bg-white px-3.5 text-sm font-medium text-ink-700 transition-colors peer-checked:border-ink-900 peer-checked:bg-ink-900 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-saffron-500 md:min-h-9">
              {text}
            </span>
          </label>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </fieldset>
  );
}

export function Textarea(p: ComponentProps<"textarea">) {
  return <textarea {...p} className={cx(inputClass, "h-auto min-h-24 py-2", p.className)} />;
}

export function Notice({ tone = "info", title, children, className }: { tone?: Tone; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cx("rounded-xl px-4 py-3 text-sm", toneClass[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cx(title && "mt-0.5", "opacity-90")}>{children}</div>}
    </div>
  );
}

/** Above a form whose unsent text was brought back after a refresh. */
export function KeptNote({ startOver }: { startOver: () => void }) {
  return (
    <p role="status" className="col-span-full flex w-full flex-wrap items-center gap-x-3 rounded-xl bg-info-50 px-4 py-1 text-sm text-info-700">
      What you typed before is back. It isn’t saved yet.
      <button type="button" onClick={startOver} className="min-h-11 cursor-pointer font-semibold underline md:min-h-9">
        Start over
      </button>
    </p>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <svg aria-hidden viewBox="0 0 64 64" className="size-16 text-saffron-400">
        <circle cx="32" cy="34" r="22" fill="currentColor" opacity=".18" />
        <path d="M18 30c4 10 24 10 28 0" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M32 12c-3 4-3 8 0 12 3-4 3-8 0-12z" fill="#1e8a43" />
      </svg>
      <p className="font-display text-lg font-semibold">{title}</p>
      {body && <div className="max-w-sm text-sm text-ink-500">{body}</div>}
      {action}
    </div>
  );
}

/** A small ring that spins; the text is for screen readers (and shows when `label` is set). */
export function Spinner({ className = "size-4 text-burgundy-600", label }: { className?: string; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <span aria-hidden className={cx("inline-block animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none", className)} />
      {label ? <span>{label}</span> : <span className="sr-only">Loading…</span>}
    </span>
  );
}

/** Shown the instant a page is tapped, while the real one is fetched: a spinner and a sketch of the page. */
export function PageLoading() {
  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4" aria-busy>
      <p className="flex items-center gap-2 text-sm font-medium text-ink-500">
        <Spinner className="size-4 text-burgundy-600" label="Loading…" />
      </p>
      <StillLoading />
      <div className="h-8 w-48 animate-pulse rounded-lg bg-cream-200 motion-reduce:animate-none" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-cream-200 motion-reduce:animate-none" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
    </div>
  );
}

export function SectionTitle({ title, href, linkLabel = "View all" }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="font-display text-xl font-semibold text-burgundy-700">{title}</h2>
      {href && (
        <Link href={href} className="text-sm font-semibold text-burgundy-600 hover:underline">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

export function Icon({ name, className = "size-5" }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {paths[name]}
    </svg>
  );
}

const paths = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  box: <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9" />,
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" />,
  cart: <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2M9 20.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1zM18 20.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1z" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />,
  zoomIn: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4M11 8v6M8 11h6" />,
  zoomOut: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4M8 11h6" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  pin: <path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  back: <path d="m15 6-6 6 6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  nav: <path d="M3 11 21 3l-8 18-2-8z" />,
  truck: <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  check: <path d="m5 12 5 5 9-10" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" />,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />,
  whatsapp: <path d="M4 20l1.3-4A8 8 0 1 1 8 18.7zM9 9c0 3 3 6 6 6l1.2-1.4-2-1-1 .8a4 4 0 0 1-2.6-2.6l.8-1-1-2z" />,
  instagram: <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM17 7h.01" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  tag: <path d="M3 12V4h8l10 10-8 8zM7.5 8.5h.01" />,
  wallet: <path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4M16 14h.01" />,
  alert: <path d="M12 3 2 20h20zM12 10v4M12 17h.01" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  logout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
  camera: (
    <>
      <path d="M4 8a2 2 0 0 1 2-2h1.5L9 4h6l1.5 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </>
  ),
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />,
  download: <path d="M12 4v12M7 11l5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />,
  refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  locate: <path d="M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 3v2M12 19v2M3 12h2M19 12h2M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
  gift: <path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.2C7 7 9 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 15 7 12 7z" />,
  bell: <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0" />,
  sound: <path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" />,
  mute: <path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  users: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6" />,
  settings: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />,
  doc: <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" />,
  store: <path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6" />,
  history: <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />,
  star: <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  heart: <path d="M12 20s-7.5-4.6-9.2-9.4A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9.2 4C19.5 15.4 12 20 12 20z" />,
  share: <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />,
};

/** "+919876543210" as people read it: "+91 98765 43210". */
export const fmtPhone = (p?: string | null) => (p ?? "").replace(/^\+91(\d{5})/, "+91\u00a0$1\u00a0");

export const fmtDate = (d: string | Date | undefined | null, withTime = true) =>
  d
    ? new Date(d).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        ...(withTime ? { hour: "numeric", minute: "2-digit" } : { year: "numeric" }),
        timeZone: "Asia/Kolkata",
      })
    : "—";
