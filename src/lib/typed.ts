/** What someone types or pastes ("+91 98765 43210", "098765 43210") as the ten digits of an Indian mobile number. */
export const tenDigits = (typed: string) =>
  typed
    .replace(/\D/g, "")
    .replace(/^(?:91|0)(?=\d{10})/, "")
    .slice(0, 10);

/** Text as people search for it: no capitals, accents or apostrophes, so "chhedas" finds Chheda's. */
export const searchKey = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’‘`]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ");
export const searchWords = (text: string) => searchKey(text).split(/\s+/).filter(Boolean);
