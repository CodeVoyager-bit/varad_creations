export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
/** A development copy must never be indexed. */
export const isIndexable = process.env.NODE_ENV === "production";
