import { describe, expect, it } from "vitest";
import { REST, shelfOf, shelvesOf } from "@/lib/subcategories";

/** Names as they are in the shop. */
const real: Record<string, Record<string, string[]>> = {
  namkeen: {
    Sev: ["Ratlami Sev", "Lasoon Sev (Garlic Sev)", "Moth Ki Sev"],
    Mixtures: ["All In One Mix", "Khatta Meetha Mixture", "Mix Farsan", "Poha Mix"],
    Bhujia: ["Aloo Bhujiya", "Bhujiya Sev"],
    Chivda: ["Patal Poha Chivda", "Mahalaxmi Chivda"],
    Chips: ["Salt N Pepper Banana Chips"],
    "Traditional snacks": ["Bhajani Chakli", "Chatpata Flavoured Dosa Khakra", "Khare Shankarpale (Salted Crisps)", "Puneri Bakarwadi"],
  },
  bakery: { Khari: ["Real Khari Premium Pack"], "Toast & rusk": ["Brown Toast", "Rusk"], Cookies: ["Nankhat Cookies"] },
  fasting: { "Chivda & snacks": ["Farali Bhel", "Kali Mirch Dana", "Batata Spicy Chivda"], Chips: ["Yellow Banana Chips"], Flours: ["Fasting Special Rajgira Aata", "Faliyari Bhajni"] },
  masala: { "Poha & jeeravan": ["Jeerawan Masala", "Munimji Poha-Chiwda Masala"], "Chat & sandwich": ["Chat Masala Sprinkler"], "Drink masala": ["Chhach Masala", "Jal-Jeera Mix Masala"], "Pickle masala": ["Achar Masala"] },
  "mixes-staples": {
    "Atta & besan": ["Bedmi Puri Mix Atta", "Besan Sada (Gram Flour)", "5G Gehu Atat"],
    "Instant mixes": ["Khaman Mix", "Dahiwada mixx", "Mendu Wada , sambhar wada", "Rava Dosa Mix"],
    "Poha, rava & daliya": ["Gehu Daliya", "Maka thuli , daliya", "Gehu fada, kitchada", "Rawa", "Suji", "Sabudana"],
    Papad: ["Gol Matol Sada Papad", "Sabudana Papad"],
    Badi: ["Moong Badi, Mangodi"],
  },
};

describe("subcategories", () => {
  it("sorts the shop's own product names", () => {
    for (const [category, shelves] of Object.entries(real)) for (const [shelf, names] of Object.entries(shelves)) for (const name of names) expect([name, shelfOf(category, name).name]).toEqual([name, shelf]);
  });

  it("a name given in Admin wins, in any capitals; clearing it goes back to the product's name", () => {
    expect(shelfOf("namkeen", "Ratlami Sev", " chivda ").name).toBe("Chivda");
    expect(shelfOf("namkeen", "Ratlami Sev", "Gift packs")).toEqual({ name: "Gift packs", slug: "gift-packs" });
    expect(shelfOf("namkeen", "Ratlami Sev", "  ").name).toBe("Sev");
    expect(shelfOf("namkeen", "Something new").name).toBe(REST);
    expect(shelfOf("gifts", "डब्बा", "डब्बे").slug).toBe("डब्बे");
  });

  it("lists only shelves with products: ours first, the shop's own next, More last; none if there is only More", () => {
    const at = (name: string, own?: string) => ({ sub: shelfOf("namkeen", name, own), image: `/${name}.webp` });
    const list = shelvesOf("namkeen", [at("Something new"), at("Box", "Gift packs"), at("Aloo Bhujiya"), at("Indori Sev"), at("Laung Sev")]);
    expect(list.map((s) => [s.name, s.count])).toEqual([["Sev", 2], ["Bhujia", 1], ["Gift packs", 1], [REST, 1]]);
    expect(list[0].packImage).toBe("/Indori Sev.webp");
    expect(shelvesOf("gifts", [{ sub: shelfOf("gifts", "Box") }])).toEqual([]);
  });
});
