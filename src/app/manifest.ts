import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MetadataRoute } from "next";

/** Changes with the picture: installed apps look for a new icon only when its address is new. */
const icon = (file: string) => `/icons/${file}?v=${createHash("sha1").update(readFileSync(join(process.cwd(), "public/icons", file))).digest("hex").slice(0, 8)}`;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Varad Creations",
    short_name: "Varad",
    description: "Indori favourites, delivered across Pune and PCMC.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    orientation: "portrait",
    categories: ["shopping", "food"],
    icons: [
      { src: icon("192.png"), sizes: "192x192", type: "image/png" },
      { src: icon("512.png"), sizes: "512x512", type: "image/png" },
      { src: icon("maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
