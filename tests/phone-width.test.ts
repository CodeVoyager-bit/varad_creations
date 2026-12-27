import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// A grid with columns only from sm:/md:/lg: up has one column on a phone that grows to its widest child,
// and the whole page with it. It needs grid-cols-1 (or other columns) for phones too.
it("every grid says how many columns a phone gets", () => {
  const bad = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => [...readFileSync(`src/${f}`, "utf8").matchAll(/["`]([^"`\n]*)["`]/g)].map((m) => [f, m[1].split(/\s+/)] as const))
    .filter(([, c]) => c.includes("grid") && c.some((x) => /^(sm|md|lg|xl):grid-cols-/.test(x)) && !c.some((x) => /^(grid-cols-|grid-flow-col|auto-cols-)/.test(x)))
    .map(([f, c]) => `${f}: ${c.join(" ")}`);
  expect(bad).toEqual([]);
});
