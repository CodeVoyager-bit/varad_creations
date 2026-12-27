# Deployment & operations

## 0. The two branches

| Branch | For | Difference |
|---|---|---|
| `main` | Coolify on the Hostinger VPS: the live shop | Photos and product videos on the server's disk |
| `vercel` | Vercel | `vercel.json`, photos in Cloudinary, no product videos (Vercel has no disk of its own and refuses uploads over 4.5 MB) |

All work goes to `main`. To bring it to Vercel: `git switch vercel && git merge main`.

## 1. Where it runs

Everything runs on one VPS and is managed in the Coolify panel, project **Varad Creations**:

| Piece | What | Notes |
|---|---|---|
| Application `varad-shop` | The Next.js app, built from the `Dockerfile` | Every push to `main` builds and goes live. The old version keeps serving until the new one is healthy; a failed build changes nothing. |
| Service `varad-database` | MongoDB 8, single-node replica set (transactions need one) | Reachable only inside the server. The app's user has readWrite on `varad` only. |
| Storage `/uploads` | Product, brand, banner, category and logo photos, and product videos | Photos are resized, stripped of metadata and saved as WebP by `src/server/storage.ts`; served by `/uploads/*` and `next/image`. Videos keep their picture and sound as uploaded (at most 3 a product, a minute and 60 MB each). Payment screenshots are **not** here: they stay in MongoDB and need a signed link plus an admin session. |
| **MiniMoth** | OTP for registration and password reset | Codes go by WhatsApp first, SMS fallback. Better Auth is the only session authority. |
| Geocoder (optional) | "Use my location" | Default is public OSM Nominatim (≤1 req/s). For real volume set `GEOCODER_URL`/`GEOCODER_KEY`. |

## 2. Environment variables

Coolify → `varad-shop` → Environment Variables; press **Redeploy** after a change.

| Variable | Build time too? |
|---|---|
| `MONGODB_URI`, `BETTER_AUTH_SECRET`, `NEXT_PUBLIC_SITE_URL` | Yes: pages are prepared from the live catalogue during the build |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (`openssl rand -base64 32`) | Yes: keeps open tabs working across a deploy |
| `MINIMOTH_API_KEY`, `CRON_SECRET`, `UPLOADS_DIR=/uploads` | No |
| `MINIMOTH_HOOK_URL`, `MINIMOTH_HOOK_TOKEN` (delivery codes by WhatsApp or SMS; without them customers see the code on their order page only) | No |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (optional, new-order notifications; make a pair with `npx tsx scripts/push-keys.ts` in the app's Terminal) | No. New values mean every device has to turn notifications on again |
| `NEXT_PUBLIC_GA_ID` (optional, Google Analytics `G-…`) | Yes. Only once the published privacy policy mentions Google Analytics |

Keep **Use Docker Build Secrets** on (Advanced), so build-time values are not stored in the image.

## 3. Deploy a change

1. Push to `main`. Progress and logs are under Deployments; **Rollback** there returns to an earlier version.
2. To run a script against the live database (`create-admin.ts`, `indexes.ts`, …), open the app's **Terminal** in Coolify and run `npx tsx scripts/create-admin.ts --name "Owner Name" --phone 98XXXXXXXX`. Do **not** run `seed-demo.ts` there.
3. Sign in at `/login`. Admin sign-in is phone + password only, so use a long password that is used nowhere else. Add more admins under Admin → **Team**; each new person sets their own password with “Forgot password”.
4. Admin → **Settings**: legal name, FSSAI number, GSTIN (or leave blank if not registered), support email, hours, grievance officer, **business UPI ID + payee name** (apps can refuse website payments to a personal ID), issue-report window and refund processing days, service-area pincodes (the starter list is unverified), logo. The dashboard's launch checklist disappears when everything is filled.
5. Admin → **Brands & categories**, **Products** (pack sizes, MRP, price, net quantity, label details copied from packs, photos), **Inventory** (receive stock with batch + expiry). Tupperware/non-food categories stay hidden until you tick "Visible".
6. Admin → **Policies & SEO**: review each draft with a lawyer/CA, save, publish.
7. Admin → **Storefront**: banner, collections; save draft → check preview → publish.
8. Add delivery partners (Admin → **Team**). They set their password with "Forgot password" on the sign-in page.

## 4. Scheduled jobs

Coolify → `varad-shop` → Scheduled Tasks runs `node scripts/maintenance.mjs` daily. Set it to 08:30 IST (`0 3 * * *`, UTC): besides releasing expired stock holds, segregating expired batches, deleting payment screenshots older than 180 days and re-checking indexes, it sends admins a “Your shop today” notification (orders waiting, late orders, low stock, expiring batches). That one is only sent between 08:00 and 21:00 IST, so a night-time schedule means no summary. Stock holds are also released at request time, so correctness doesn't depend on it. The nightly backup is a cron job on the server itself (section 7).

## 5. Domain, SEO and Search Console

1. The domain's `A` record (`@`) points at the VPS and `www` follows it. Coolify's proxy issues and renews the HTTPS certificate.
2. For a different domain, change the domain in Coolify and `NEXT_PUBLIC_SITE_URL`, then redeploy.
3. Google Search Console → add a **Domain property** → verify via the DNS TXT record at your registrar → Sitemaps → submit `https://<domain>/sitemap.xml`.
4. Indexed: home, `/products`, `/categories`, `/brands`, `/c/*`, `/b/*`, active `/p/*`, policy pages. Excluded: admin, delivery, account, orders, cart, checkout, auth pages, search, API (robots + `noindex` headers; real protection is server-side auth). Discontinued products stay reachable with `noindex` and drop out of the sitemap. Renamed slugs leave permanent redirects. Unknown product/category/brand URLs return HTTP 404.
5. No ranking or indexing outcome is guaranteed.

## 6. Security notes

- Every admin/delivery/customer page and server action re-checks the session, role and ownership on the server. Proxy redirects are only a convenience.
- Admins: phone + password (no second factor), sessions last 30 days like everyone's (changing the password or role ends them), all changes go to the audit log (prices, stock, payments, refunds, settings, content, deliveries, users, customer-record views, file views, CSV exports).
- Rate limits: Better Auth (sign-in, reset, invite redemption — stored in MongoDB) plus app-level limits on registration OTPs (per IP and per number), checkout, UPI submissions, support requests, location lookups.
- Account enumeration: sign-in errors are generic; password-reset responses are identical whether or not the number exists; registration says straight away when a number already has an account (the shop's choice, so nobody waits for a code they can't use), limited to 6 tries per address in 10 minutes.
- Uploads: JPEG/PNG/WebP only, detected from file bytes, ≤4 MB (bigger phone photos are made smaller in the browser first), re-encoded on the server; SVG rejected. Product videos: admins only, MP4/MOV/WebM by file bytes, ≤60 MB; HEVC refused (many devices cannot play it), and the place and phone details in the file are blanked.
- Private responses send `Cache-Control: private, no-store`; the service worker caches only the offline page.
- Content-Security-Policy (`next.config.ts`) allows only the shop itself and Google Analytics. Another third-party script needs its address added there. Inline scripts are allowed, because nonces would force every page dynamic.
- Customers can delete their own account (My account → Settings → Delete my account, password needed). Orders and bills are kept; it is refused while an order, payment check or refund is open.
- Parcels are handed over against a 6-digit code only the customer and admins see. It is on the order page, and goes to the phone on the order by WhatsApp or SMS when the partner picks the parcels up (needs `MINIMOTH_HOOK_URL` and `MINIMOTH_HOOK_TOKEN`). The partner can add a photo; the customer and admins see it, and it is deleted after 180 days. A partner can deliver without it only by writing who took the parcel; admins see that on the order.

## 7. Backups & recovery

- `ops/backup.sh`, run by cron on the server, writes the whole database and all photos to `/var/backups/varad` every night. Failures go to the system log (`journalctl -t varad-backup`).
- The same files are then copied off the server with rclone (Cloudflare R2). Neither place is pruned. Product videos are left out of the nightly archive and copied off the server once each, to `videos/`. The copy that runs on the server has the target written in it; if you replace it with `ops/backup.sh`, set `OFFSITE` in `/etc/varad-backup.env` first.
- `https://<domain>/api/health` answers 200 while the shop and its database work and 503 when the database doesn't: point an uptime monitor at it.
- Restore: pipe `db-….archive.gz` into `mongorestore --archive --gzip --drop --oplogReplay` inside the database container (as root), unpack `uploads-….tar.gz` over the uploads folder, and copy `videos/` from off-site back into it.
- Restore drill (quarterly): restore the latest backup into a throwaway MongoDB container and check the counts of orders and products.
- Secrets: rotating `BETTER_AUTH_SECRET` signs everyone out and invalidates outstanding payment-file links.

## 8. Verified vs not verified

Verified in this repository: `npm test` (including concurrency on a real replica set), `npm run build`, lint/type-check, and browser runs on a production build of cash and UPI orders from cart to delivery (coupon, payment query, item change, missed delivery, new code, refund, review, support), temporary-partner access, customer notifications in Chrome, pausing the shop, account deletion, product/stock/home page/policy editing, lost connections, photo zoom and product videos, and access attempts by guests, customers and partners; HTTP status checks for 404s, redirects and cache headers on a production build.

Not verified (needs live credentials or real devices): a full order on the live site, UPI deep links on Android/iOS UPI apps, notifications and geolocation prompts on real phones, PWA install prompts, WebView wrapper behaviour.
