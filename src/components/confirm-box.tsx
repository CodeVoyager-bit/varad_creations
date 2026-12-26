"use client";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "./ui";

/** `yes` says what will happen ("Save settings"), never just "OK". `danger`: it takes something away. */
export interface Ask {
  title: string;
  body?: string;
  yes: string;
  no?: string;
  danger?: boolean;
}

let open: ((a: Ask) => Promise<boolean>) | undefined;
/** Asks before something important, in the shop's own box: `if (!(await ask({ … }))) return;` */
export const ask = (a: Ask) => open?.(a) ?? Promise.resolve(false);

/** The one box behind every ask(), in the root layout. */
export function ConfirmBox() {
  const box = useRef<HTMLDialogElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  const answer = useRef<(ok: boolean) => void>(undefined);
  const openedAt = useRef(0);
  const [a, setA] = useState<Ask>({ title: "", yes: "" });
  const id = useId();

  useEffect(() => {
    open = (next) =>
      new Promise((resolve) => {
        flushSync(() => setA(next)); // the words are there before a screen reader is sent to the box
        answer.current = resolve;
        openedAt.current = performance.now();
        box.current!.returnValue = "";
        box.current!.showModal();
        (next.danger ? no : yes).current!.focus();
      });
    return () => {
      open = undefined;
    };
  }, []);

  return (
    // closes with a button, Esc or the phone's back gesture; not by a tap beside it, or a double tap would open and close it
    <dialog ref={box} className="sheet max-w-md!" aria-labelledby={`${id}t`} aria-describedby={a.body ? `${id}b` : undefined} onClose={() => answer.current?.(box.current!.returnValue === "yes")}>
      <form method="dialog" className="space-y-2 p-5">
        <h2 id={`${id}t`} className="font-display text-xl font-semibold text-balance break-words">
          {a.title}
        </h2>
        {a.body && (
          <p id={`${id}b`} className="text-[15px] break-words text-ink-700">
            {a.body}
          </p>
        )}
        <div className="flex gap-2 pt-3">
          <Button ref={no} value="no" size="lg" variant="secondary" className="flex-1">
            {a.no ?? "Cancel"}
          </Button>
          <Button
            ref={yes}
            value="yes"
            size="lg"
            variant={a.danger ? "danger" : "primary"}
            className="flex-1"
            // the second tap of a double tap can land here; it must not answer for them
            onClick={(e) => performance.now() - openedAt.current < 400 && e.preventDefault()}
          >
            {a.yes}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
