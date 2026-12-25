import { ImageResponse } from "next/og";

export const alt = "Varad Creation — Indori namkeen and snacks, delivered across Pune and PCMC";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Shown when a page without its own photo is shared (WhatsApp, Instagram, Google). */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#861c30", color: "#fbf5ea" }}>
        <div style={{ fontSize: 112, fontWeight: 700 }}>Varad Creation</div>
        <div style={{ fontSize: 46, marginTop: 20 }}>Indori namkeen & snacks</div>
        <div style={{ fontSize: 34, marginTop: 16, opacity: 0.85 }}>Delivered across Pune and PCMC</div>
      </div>
    ),
    size,
  );
}
