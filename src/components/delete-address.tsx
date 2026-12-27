"use client";
import { useState, useTransition } from "react";
import { deleteAddress } from "@/app/actions/customer";
import type { SavedAddress } from "./address-form";
import { ask } from "./confirm-box";
import { Button, cx, Icon, offline } from "./ui";

/** Asks first. Past orders keep their own copy of the address, so nothing else changes. */
export function DeleteAddress({ a, onDeleted, iconOnly, className }: { a: SavedAddress; onDeleted: () => void; iconOnly?: boolean; className?: string }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const where = `${a.flat}, ${a.building}, ${a.street}, ${a.city} ${a.pincode}`;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cx("text-danger-600 hover:bg-danger-50", iconOnly && "w-11 shrink-0 px-0!", className)}
        aria-label={`Delete ${a.label}: ${where}`}
        disabled={pending}
        onClick={async () => {
          if (!(await ask({ title: `Delete the address “${a.label}”?`, body: where, yes: "Delete", danger: true }))) return;
          start(async () => {
            const r = await deleteAddress(a.id).catch(offline);
            setError(r.ok ? "" : r.error);
            if (r.ok) onDeleted();
          });
        }}
      >
        <Icon name="trash" /> {!iconOnly && "Delete"}
      </Button>
      {error && (
        <p role="alert" className="basis-full px-3 pb-3 text-sm text-danger-600">
          {error}
        </p>
      )}
    </>
  );
}
