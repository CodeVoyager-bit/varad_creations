"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AdminResult } from "@/app/actions/admin";
import { useFormDraft, useJustTyped } from "@/lib/draft";
import { ask, type Ask } from "./confirm-box";
import { Button, cx, KeptNote, Notice, offline, onFormSubmit, Spinner, type ButtonProps } from "./ui";

type Act = (fd: FormData) => Promise<AdminResult>;

/** The action saved the form and moved on to another admin page (not to signing in). */
const savedAndMovedOn = (e: unknown) => /^NEXT_REDIRECT;\w+;\/admin\//.test((e as { digest?: string })?.digest ?? "");

/**
 * Server-action form with pending, error and success states. Refreshes server data on success.
 * `draft`: a name of its own, under which what is typed survives a refresh until it is saved.
 */
export function ActionForm({ action, children, className, confirm, draft, resetOnSuccess, onDone }: { action: Act; children: React.ReactNode; className?: string; confirm?: Ask; draft?: string; resetOnSuccess?: boolean; onDone?: (r: AdminResult) => void }) {
  const router = useRouter();
  const [res, setRes] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();
  const { ref, kept, done, startOver } = useFormDraft(draft);
  return (
    <form
      ref={ref}
      method="post" // submitted before the page is ready, what was typed stays out of the address (and the logs)
      className={className}
      onSubmit={onFormSubmit(async (fd, form) => {
        if (confirm && !(await ask(confirm))) return;
        start(async () => {
          const r = await action(fd).catch((e) => {
            if (savedAndMovedOn(e)) startOver(); // this page stays in memory, and would show it again
            return offline(e);
          });
          setRes(r);
          onDone?.(r);
          if (r.ok) {
            if (resetOnSuccess) form.reset();
            done();
            router.refresh();
          }
        });
      })}
    >
      {kept && <KeptNote startOver={startOver} />}
      {/* "contents" lets the form's grid or flex reach the fields; space-y only reaches direct children, so it is repeated here */}
      <fieldset disabled={pending} className={cx("contents", className?.match(/\bspace-y-\S+/)?.[0])}>
        {children}
      </fieldset>
      {pending && (
        <p className="col-span-full mt-2 flex items-center gap-2 text-sm font-medium text-ink-500">
          <Spinner className="size-4 text-burgundy-600" label="Saving…" />
        </p>
      )}
      {!pending && res && (res.ok ? res.message && <Notice tone="good" className="col-span-full mt-2">{res.message}</Notice> : <Notice tone="bad" className="col-span-full mt-2">{res.error}</Notice>)}
    </form>
  );
}

/** One-tap suggestions for a field in the same form; what's filled in can still be edited. */
export function QuickPick({ name, options }: { name: string; options: (string | [label: string, value: string])[] }) {
  return (
    <div className="flex w-full flex-wrap gap-1.5">
      {options.map((o) => {
        const [label, value] = typeof o === "string" ? [o, o] : o;
        return (
          <button
            key={label}
            type="button"
            onClick={(e) => {
              const el = e.currentTarget.form?.elements.namedItem(name);
              if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = value;
            }}
            className="min-h-11 cursor-pointer rounded-full bg-cream-100 px-3.5 text-sm text-ink-700 ring-1 ring-black/5 hover:bg-cream-200 active:scale-[0.97] md:min-h-9"
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Photo upload, one request per file, so several large photos don't exceed the request size limit. */
export function UploadForm({ action, children, className }: { action: Act; children: React.ReactNode; className?: string }) {
  return (
    <ActionForm
      resetOnSuccess
      className={className}
      action={async (fd) => {
        let r: AdminResult = { ok: true };
        for (const file of fd.getAll("files")) {
          const one = new FormData();
          one.set("files", file);
          r = await action(one).catch(offline);
          if (!r.ok) break;
        }
        return r;
      }}
    >
      {children}
    </ActionForm>
  );
}

/** One-click action (no inputs), e.g. "Accept order". */
export function ActionButton({ action, children, confirm, ...p }: Omit<ButtonProps, "action"> & { action: () => Promise<AdminResult>; confirm?: Ask }) {
  const router = useRouter();
  const [res, setRes] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        {...p}
        type="button"
        disabled={pending || p.disabled}
        onClick={async () => {
          if (confirm && !(await ask(confirm))) return;
          start(async () => {
            const r = await action().catch(offline);
            setRes(r);
            if (r.ok) router.refresh();
          });
        }}
      >
        {pending ? <Spinner className="size-4" label="Working…" /> : children}
      </Button>
      {res && !res.ok && <span className="text-xs font-medium text-danger-600">{res.error}</span>}
      {res?.ok && res.message && <span className="text-xs font-medium text-leaf-700">{res.message}</span>}
    </span>
  );
}

/** `draft`: the name its form keeps typed text under, so that it opens again after a refresh. */
export function Disclosure({ label, children, draft, variant = "secondary" }: { label: string; children: React.ReactNode; draft?: string; variant?: ButtonProps["variant"] }) {
  const [opened, setOpen] = useState<boolean>();
  if (useJustTyped([draft]) && opened === undefined) setOpen(true);
  const open = !!opened;
  return (
    <div className={cx(open && "w-full")}>
      <Button size="sm" variant={variant} type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        {label}
      </Button>
      {open && <div className="mt-2 rounded-xl border border-cream-300 bg-cream-50 p-3">{children}</div>}
    </div>
  );
}

export function InviteLink({ link, phone }: { link: string; phone?: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Varad Creations delivery access (valid 2 hours, single use): ${link}`;
  return (
    <div className="space-y-2 rounded-xl bg-saffron-50 p-3 text-sm">
      <p className="font-semibold text-saffron-700">Share this link with the partner only. It works once and is shown only now.</p>
      <p className="break-all font-mono text-xs">{link}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy link"}
        </Button>
        {phone && (
          <a className="inline-flex h-9 items-center rounded-xl bg-leaf-600 px-3 text-sm font-semibold text-white" target="_blank" rel="noopener" href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`}>
            Send on WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

export function SelectAll({ name, formId }: { name: string; formId: string }) {
  return (
    <input
      type="checkbox"
      aria-label="Select all"
      className="accent-burgundy-600"
      onChange={(e) => document.querySelectorAll<HTMLInputElement>(`#${formId} input[name="${name}"]`).forEach((c) => (c.checked = e.target.checked))}
    />
  );
}
