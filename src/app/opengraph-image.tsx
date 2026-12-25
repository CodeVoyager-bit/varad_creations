import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Varad Creations — Indori namkeen and snacks, delivered across Pune and PCMC";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Shown when a page without its own photo is shared (WhatsApp, Instagram, Google). */
export default async function OpengraphImage() {
  const logo = await readFile(join(process.cwd(), "public/brand/varad-round.png"), "base64");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#fff", color: "#141414" }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- drawn into the picture, not a page */}
        <img src={`data:image/png;base64,${logo}`} width={480} height={480} />
        <div style={{ fontSize: 38, marginTop: 20 }}>Delivered across Pune and PCMC</div>
      </div>
    ),
    size,
  );
}
