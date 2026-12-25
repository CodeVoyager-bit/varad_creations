import { expect, test } from "vitest";
import { packShots } from "@/server/storefront";

const p = (brand: string, image?: string) => ({ brand: { name: brand, slug: brand }, image });

test("category pictures: each brand's best-ranked pack first, then the rest, three at most", () => {
  expect(packShots([p("a", "a-best"), p("b", "b-best"), p("a", "a2"), p("c", "c-best"), p("b", "b2")])).toEqual(["a-best", "b-best", "c-best"]);
  expect(packShots([p("a", "a-best"), p("a", "a2"), p("a", "a3"), p("a", "a4")])).toEqual(["a-best", "a2", "a3"]);
  expect(packShots([p("a"), p("a", "a2"), p("b")])).toEqual(["a2"]); // no photo, not counted
});
