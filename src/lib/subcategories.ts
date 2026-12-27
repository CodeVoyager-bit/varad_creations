import type { ShopSub } from "./shop-types";

/**
 * The shelves inside a category, worked out from what a product is called, so nobody has to sort the range
 * by hand. A name given to a product in Admin wins. First match counts, and the shop shows them in this order.
 */
const SHELVES: Record<string, [name: string, match: RegExp][]> = {
  namkeen: [
    ["Sev", /^(?!.*(bhuji|mix)).*\bsev\b/],
    ["Mixtures", /mix|farsan|khatta mee?tha/],
    ["Bhujia", /bhuji/],
    ["Chivda", /chiv?w?da/],
    ["Chips", /chips|wafer/],
    ["Traditional snacks", /chakli|khakra|kadboli|shankarpal|bh?akarwadi|mathri/],
  ],
  bakery: [
    ["Khari", /khari/],
    ["Toast & rusk", /toast|rusk/],
    ["Cookies", /cookie|biscuit|nankh/],
  ],
  pickles: [
    ["Mango", /mango|keri|\baam\b/],
    ["Lemon", /lemon|nimbu|limbu/],
    ["Chilli", /chill?i|mirch/],
    ["Mixed", /mix/],
  ],
  fasting: [
    ["Chivda & snacks", /chiv?w?da|mixture|bhel|aloo|dana/],
    ["Chips", /chips|wafer/],
    ["Flours", /\ba+t+a\b|bhajni|flour/],
  ],
  sweets: [
    ["Gulab jamun", /gulab/],
    ["Soan papdi", /so[ah]?n/],
    ["Shankarpali", /shankarpal/],
  ],
  masala: [
    ["Poha & jeeravan", /poha|jeera?van|jeera?wan/],
    ["Chat & sandwich", /cha+t|sandwich/],
    ["Drink masala", /chha+ch|jal\W?jeera/],
    ["Pickle masala", /achar|pickle/],
  ],
  "mixes-staples": [
    ["Atta & besan", /\ba+t+at?\b|besan|flour/], // "atat" is a slip that is easy to make
    ["Instant mixes", /mix|wada|vada/],
    ["Papad", /papad/],
    ["Poha, rava & daliya", /poha|dal[iy]+a|thuli|fada|\bra[wv]a\b|suji|sooji|sabudana/],
    ["Badi", /\b[bvw]adi\b|mangodi/],
  ],
  papad: [
    ["Moong papad", /moong/],
    ["Chana papad", /chana/],
    ["Plain papad", /sadh?a|plain/],
  ],
};
/** What no rule and nobody has placed yet. */
export const REST = "More";

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || name.toLowerCase();

/** What Admin offers for a category. */
export const shelfNames = (category: string) => (SHELVES[category] ?? []).map(([name]) => name);

/** `own` is the name given in Admin; an existing shelf typed in other capitals is that shelf. */
export function shelfOf(category: string, product: string, own?: string): { name: string; slug: string } {
  const shelves = SHELVES[category] ?? [];
  const typed = own?.trim();
  const name = typed ? (shelves.find(([n]) => slug(n) === slug(typed))?.[0] ?? typed) : (shelves.find(([, match]) => match.test(product.toLowerCase()))?.[0] ?? REST);
  return { name, slug: slug(name) };
}

/** The shelves of a category that have something on them. A category with nothing but "More" has none. */
export function shelvesOf(category: string, products: { sub: { name: string; slug: string }; image?: string }[]): ShopSub[] {
  const found = new Map<string, ShopSub>();
  for (const { sub, image } of products) {
    const s = found.get(sub.slug) ?? { ...sub, count: 0 };
    found.set(sub.slug, { ...s, count: s.count + 1, packImage: s.packImage ?? image });
  }
  const order = shelfNames(category).map(slug);
  const at = (s: ShopSub) => (s.name === REST ? 999 : order.indexOf(s.slug) + 1 || 998); // the shop's own names after ours
  const list = [...found.values()].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name));
  return list.every((s) => s.name === REST) ? [] : list;
}
