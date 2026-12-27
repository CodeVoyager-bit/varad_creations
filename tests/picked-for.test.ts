import { expect, it } from "vitest";
import { pickedFor, type ShopProduct } from "@/lib/shop-types";

const p = (id: string, category = "namkeen", more: Partial<ShopProduct> = {}, inStock = true) =>
  ({ id, name: id, category: { slug: category, name: category }, bestseller: false, featured: false, variants: [{ inStock }], ...more }) as unknown as ShopProduct;
const ids = (viewed: string[], bought: string[], shop: ShopProduct[]) => pickedFor(viewed, bought, shop).map((x) => x.id).join(" ");

it("one row: viewed, then bought, then others with their categories first, nothing twice", () => {
  const shop = [p("a"), p("b", "fasting"), p("c"), p("d", "sweets"), p("e", "fasting", { featured: true }), p("f", "namkeen", { bestseller: true }), p("g", "namkeen", {}, false), p("h"), p("i"), p("j")];
  expect(ids(["b", "a"], ["a", "b"], shop)).toBe("b a e c h i j d"); // e is featured, d is another category; f is a bestseller and g is sold out
  expect(ids(["gone"], ["d"], shop).split(" ")).toHaveLength(8);
  expect(ids([], [], shop)).toBe("");
  expect(ids(["g", "a"], [], shop)).toBe("a c h i j e b d g"); // a sold-out one goes last and takes no place from the others
  expect(pickedFor(shop.map((x) => x.id), [], shop)).toHaveLength(10); // a long history is not cut short here
});
