import { expect, it } from "vitest";
import { withoutRepeats, type ShopProduct } from "@/lib/shop-types";

const row = (ids: string) => ids.split(" ").map((id) => ({ id }) as ShopProduct);
const ids = (rows: ShopProduct[][]) => rows.map((r) => r.map((p) => p.id).join(" "));

it("home rows: a product is shown once, but a row is never left nearly empty", () => {
  expect(ids(withoutRepeats([row("a b"), row("b c d e f"), row("a f g h i j")]))).toEqual(["a b", "c d e f", "g h i j"]);
  expect(ids(withoutRepeats([row("a b"), row("a b c")]))).toEqual(["a b", "a b c"]); // only c would be left
  expect(withoutRepeats([[], row("a b c d")])[0]).toEqual([]);
});
