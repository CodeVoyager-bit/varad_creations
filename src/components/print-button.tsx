"use client";
import { Button, cx } from "./ui";

export function PrintButton({ className }: { className?: string }) {
  return (
    <Button size="sm" variant="secondary" type="button" onClick={() => window.print()} className={cx("no-print", className)}>
      Print / save PDF
    </Button>
  );
}
