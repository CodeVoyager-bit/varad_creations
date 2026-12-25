import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { BURGUNDY, CREAM } from "@/lib/brand";

export const alt = "Varad Creation — Indori namkeen and snacks, delivered across Pune and PCMC";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Shown when a page without its own photo is shared (WhatsApp, Instagram, Google). */
export default async function OpengraphImage() {
  const logo = await readFile(join(process.cwd(), "public/brand/varad-logo-light.png"), "base64");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: BURGUNDY, color: CREAM }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- drawn into the picture, not a page */}
        <img src={`data:image/png;base64,${logo}`} width={920} height={181} />
        <div style={{ fontSize: 46, marginTop: 36 }}>Indori namkeen & snacks</div>
        <div style={{ fontSize: 34, marginTop: 16, opacity: 0.85 }}>Delivered across Pune and PCMC</div>
      </div>
    ),
    size,
  );
}
