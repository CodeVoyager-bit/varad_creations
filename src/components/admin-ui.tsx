"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AdminResult } from "@/app/actions/admin";
import { useFormDraft, useJustTyped } from "@/lib/draft";
import { ask, type Ask } from "./confirm-box";
import { Button, cx, Icon, KeptNote, Notice, offline, onFormSubmit, Spinner, type ButtonProps } from "./ui";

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
/** `to`: the page to go on to once it worked. */
export function ActionButton({ action, children, confirm, to, ...p }: Omit<ButtonProps, "action"> & { action: () => Promise<AdminResult>; confirm?: Ask; to?: string }) {
  const router = useRouter();
  const [res, setRes] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className={cx("flex-col gap-1", p.block ? "flex w-full" : "inline-flex")}>
      <Button
        {...p}
        type="button"
        disabled={pending || p.disabled}
        onClick={async () => {
          if (confirm && !(await ask(confirm))) return;
          start(async () => {
            const r = await action().catch(offline);
            setRes(r);
            if (!r.ok) return;
            if (to) router.push(to);
            router.refresh();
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
/** `block`: a button as wide as the page on a phone, so several under each other line up. */
export function Disclosure({ label, children, draft, variant = "secondary", block }: { label: string; children: React.ReactNode; draft?: string; variant?: ButtonProps["variant"]; block?: boolean }) {
  const [opened, setOpen] = useState<boolean>();
  if (useJustTyped([draft]) && opened === undefined) setOpen(true);
  const open = !!opened;
  return (
    <div className={cx(open ? "w-full" : block && "max-md:w-full")}>
      <Button size="sm" variant={variant} className={cx(block && "max-md:w-full")} type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        {label}
      </Button>
      {open && <div className="mt-2 rounded-xl border border-cream-300 bg-cream-50 p-3">{children}</div>}
    </div>
  );
}

/** A temporary partner's link. Until the parcels are picked up it can go to someone else too: whoever opens it gives their own name and number. */
export function InviteLink({ link, name, phone, until, fixed }: { link: string; name: string; phone: string; until: string; fixed?: boolean }) {
  const [copied, setCopied] = useState("");
  const first = name.split(" ")[0];
  const text = encodeURIComponent(`Varad Creations delivery: open this link and type your mobile number. It works until ${until}, or until everything is delivered. ${link}`);
  const button = "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-center font-semibold";
  return (
    <div className="space-y-2 text-sm">
      <a className={`${button} bg-leaf-600 text-white`} target="_blank" rel="noopener" href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${text}`}>
        <Icon name="whatsapp" className="size-5 shrink-0" /> Send to {first}
      </a>
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        {!fixed && (
          <a className={`${button} bg-leaf-100 text-leaf-700`} target="_blank" rel="noopener" href={`https://wa.me/?text=${text}`}>
            Send to someone else
          </a>
        )}
        <Button
          type="button"
          variant="secondary"
          className="h-auto min-h-11"
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setCopied("Copied"),
              () => setCopied("Couldn’t copy"),
            )
          }
        >
          {copied || "Copy link"}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {copied}
      </p>
      {!fixed && <p className="text-ink-700">{first} not available? Send the same link to someone else. They type their own number and name, and the delivery moves to them.</p>}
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
