import type { NextConfig } from "next";

const privateNoStore = [
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

// Pages are prerendered, so inline scripts can't carry a nonce; this still stops scripts, frames, forms and
// uploads of data from or to any other site. Google's hosts are for Analytics.
// analytics.google.com is listed by itself because *. doesn't cover it. Google's ad hosts stay out: the privacy policy says so.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://*.googletagmanager.com${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.googletagmanager.com",
  "media-src 'self' blob:", // product videos; blob: is Admin looking at a picked file before it is sent
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  serverExternalPackages: ["mongodb", "sharp"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    // payment screenshots and product images are posted through server actions
    serverActions: { bodySizeLimit: "6mb" },
    // private pages deliberately block on the session, and product/category pages resolve
    // params up front so unknown slugs get a real 404; validate only segments that opt in
    instantInsights: { validationLevel: "manual-warning" },
  },
  images: {
    localPatterns: [{ pathname: "/uploads/**", search: "" }, { pathname: "/brand/**", search: "" }],
    // only for the old Atlas copy of the data, whose photos still point at Cloudinary
    remotePatterns: [new URL("https://res.cloudinary.com/tqtz6tzq/image/upload/**")],
    minimumCacheTTL: 2678400, // uploads get a new file name when they change
    contentDispositionType: "inline", // "Open image in new tab" shows the photo; Next's default downloads it. Safe: no SVGs
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      // Next's own header lets a browser show its old copy of a page for 23 hours, which is meant for a CDN: phones
      // kept opening the version from before an update. Now they ask first (a page that is still the same isn't sent again).
      { source: "/((?!_next/|uploads/|api/|search-index|.*\\.).*)", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      ...["/admin/:path*", "/delivery/:path*", "/account/:path*", "/orders/:path*", "/checkout", "/cart", "/api/:path*"].map(
        (source) => ({ source, headers: privateNoStore }),
      ),
    ];
  },
};

export default nextConfig;
