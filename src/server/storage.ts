import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { GridFSBucket, ObjectId } from "mongodb";
import sharp from "sharp";
import { db } from "@/lib/db";
import { AppError } from "./core";

/**
 * Public product/brand/banner/logo images: Cloudinary (CLOUDINARY_URL), because Vercel has no disk of its own;
 * public/uploads in development. Production without Cloudinary refuses uploads.
 * Private payment screenshots: GridFS in MongoDB, never public, served only through an
 * authenticated route with short-lived signed links.
 */

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
};

/** Trusts the bytes, not the browser-supplied type. SVG is rejected (can carry script). */
async function readImage(file: File) {
  if (!(file instanceof File) || file.size === 0) throw new AppError("Choose an image.");
  if (file.size > MAX_IMAGE_BYTES) throw new AppError("Image must be 4 MB or smaller.");
  const buf = Buffer.from(await file.arrayBuffer());
  const type = Object.entries(TYPES).find(([, t]) => t.magic(buf));
  if (!type) throw new AppError("Only JPEG, PNG or WebP images are allowed.");
  return { buf, contentType: type[0], ext: type[1].ext };
}

/** Where public photos live: a mounted folder on the server (UPLOADS_DIR), public/uploads in development. */
const uploadsDir = () => process.env.UPLOADS_DIR || path.join(process.cwd(), "public", "uploads");
const FOLDERS = ["products", "brands", "banners", "categories", "site"] as const;

/** Upright, at most 2000px, metadata (e.g. phone GPS) dropped; packs and logos lose their empty margins. */
export async function processImage(buf: Buffer, folder: (typeof FOLDERS)[number]) {
  const render = (trim: boolean) => {
    const img = sharp(buf).autoOrient();
    if (trim) img.trim({ threshold: 10 });
    return img.resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
  };
  if (folder === "products" || folder === "brands") {
    // a photo that is one flat colour has nothing left to trim: keep it whole
    const trimmed = await render(true).catch(() => null);
    if (trimmed) return trimmed;
  }
  return render(false).catch(() => {
    throw new AppError("This image could not be read. Try another photo.");
  });
}

/** CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name> (Cloudinary dashboard → API Keys). */
function cloudinary() {
  const raw = process.env.CLOUDINARY_URL;
  if (!raw) return null;
  const u = new URL(raw);
  return { cloud: u.hostname, key: decodeURIComponent(u.username), secret: decodeURIComponent(u.password) };
}

/** Cloudinary upload signature: params sorted by name as k=v joined by &, API secret appended, SHA-1. */
export function cloudinarySignature(params: Record<string, string | number>, secret: string) {
  const s = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(s + secret).digest("hex");
}

async function saveToCloudinary(c: NonNullable<ReturnType<typeof cloudinary>>, webp: Buffer, folder: string) {
  const params = { folder: `varad/${folder}`, timestamp: Math.floor(Date.now() / 1000) };
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(webp)], { type: "image/webp" }));
  form.set("api_key", c.key);
  for (const [k, v] of Object.entries(params)) form.set(k, String(v));
  form.set("signature", cloudinarySignature(params, c.secret));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${c.cloud}/image/upload`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  const body = (await res.json().catch(() => ({}))) as { secure_url?: string; error?: { message?: string } };
  if (!res.ok || !body.secure_url) {
    console.error("[storage] Cloudinary upload failed", res.status, body.error?.message);
    throw new AppError("Image upload failed. Please try again.");
  }
  return body.secure_url;
}

export async function savePublicImage(file: File, folder: (typeof FOLDERS)[number]) {
  const { buf } = await readImage(file);
  const out = await processImage(buf, folder);
  const c = cloudinary();
  if (c) return saveToCloudinary(c, out, folder);
  if (process.env.NODE_ENV === "production") throw new AppError("Image storage is not configured (CLOUDINARY_URL missing).");
  const name = `${folder}/${Date.now()}-${randomBytes(6).toString("hex")}.webp`;
  const dest = path.join(uploadsDir(), name);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, out);
  return `/uploads/${name}`;
}

const PUBLIC_NAME = new RegExp(`^(${FOLDERS.join("|")})/[a-z0-9-]+\\.(webp|png|jpg)$`);

/** null unless the path is exactly a file name we generate, so it can't leave the uploads folder. */
export async function readPublicImage(name: string) {
  const m = PUBLIC_NAME.exec(name);
  if (!m) return null;
  const buf = await readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ uploadsDir(), name)).catch(() => null);
  return buf && { buf, contentType: m[2] === "jpg" ? "image/jpeg" : `image/${m[2]}` };
}

/** false on a host without its own disk (the vercel branch), where Admin then offers no videos. */
export const VIDEOS_ON: boolean = false;
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

/** What the file's own first bytes say it is; MOV is served as MP4, which is how browsers play it. */
export function videoExt(b: Buffer): "mp4" | "mov" | "webm" | null {
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "webm";
  if (b.subarray(4, 8).toString("latin1") !== "ftyp") return null;
  return b.subarray(8, 12).toString("latin1") === "qt  " ? "mov" : "mp4";
}

/** The boxes an MP4 or MOV is made of, between two places in the file. */
function* boxes(b: Buffer, at = 0, to = b.length) {
  while (at + 16 <= to) {
    const short = b.readUInt32BE(at); // 1 = the real size follows the name, 0 = up to the end
    const size = short === 1 ? Number(b.readBigUInt64BE(at + 8)) : short || to - at;
    const body = at + (short === 1 ? 16 : 8);
    if (at + size < body) return;
    yield { type: b.toString("latin1", at + 4, at + 8), at, body, end: Math.min(at + size, to) };
    at += size;
  }
}

/** iPhones can record in HEVC, which many Android phones and PCs can't play. The file's index ("moov") names the format. */
export const isHevc = (b: Buffer) => [...boxes(b)].some((x) => x.type === "moov" && /hvc1|hev1/.test(b.toString("latin1", x.body, x.end)));

/**
 * Phones write where and on what a video was filmed next to its index. Those notes are blanked where they
 * are, so nothing else in the file moves. ponytail: not a GPS track some action cameras add as a stream.
 */
export function dropPlace(b: Buffer, from = 0, to = b.length) {
  for (const x of boxes(b, from, to)) {
    if (x.type === "moov" || x.type === "trak") dropPlace(b, x.body, x.end);
    else if (["udta", "meta", "uuid"].includes(x.type)) {
      b.write("free", x.at + 4, "latin1");
      b.fill(0, x.body, x.end);
    }
  }
  return b;
}

/** Picture and sound are kept exactly as uploaded. ponytail: held in memory while it is saved (60 MB at most, admins only). */
export async function savePublicVideo(file: File) {
  if (!(file instanceof File) || !file.size) throw new AppError("Choose a video.");
  if (file.size > MAX_VIDEO_BYTES) throw new AppError(`Videos must be ${MAX_VIDEO_BYTES / 1024 / 1024} MB or smaller. Trim it on the phone first.`);
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = videoExt(buf);
  if (!ext) throw new AppError("Only MP4, MOV or WebM videos are allowed.");
  if (isHevc(buf)) throw new AppError("This video is in the iPhone’s HEVC format, which many phones and computers can’t play. On the iPhone, choose Settings › Camera › Formats › Most Compatible and record it again, or save it as H.264 first.");
  const name = `products/${Date.now()}-${randomBytes(6).toString("hex")}.${ext}`;
  await mkdir(path.join(uploadsDir(), "products"), { recursive: true });
  await writeFile(path.join(uploadsDir(), name), ext === "webm" ? buf : dropPlace(buf));
  return `/uploads/${name}`;
}

const VIDEO_NAME = /^products\/[a-z0-9-]+\.(mp4|mov|webm)$/;

/** Deletes one of our own files; anything else, or a file already gone, is left alone. */
export async function removePublicFile(url: string) {
  const name = url.replace(/^\/uploads\//, "");
  if (PUBLIC_NAME.test(name) || VIDEO_NAME.test(name)) await unlink(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ uploadsDir(), name)).catch(() => {});
}

/** The part of a file a player asked for; null = the whole file, "bad" = past its end. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null | "bad" {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? "bad" : { start, end };
}

/** A video streamed from disk, whole or in ranges: Safari plays nothing without them. null = not a video of ours. */
export async function videoResponse(name: string, range: string | null) {
  const m = VIDEO_NAME.exec(name);
  const file = path.join(/*turbopackIgnore: true*/ uploadsDir(), name);
  const info = m && (await stat(/*turbopackIgnore: true*/ file).catch(() => null));
  if (!m || !info) return null;
  const r = byteRange(range, info.size);
  const headers = { "Content-Type": m[1] === "webm" ? "video/webm" : "video/mp4", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=31536000, immutable" };
  if (r === "bad") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${info.size}` } });
  const { start, end } = r ?? { start: 0, end: info.size - 1 };
  return new Response(Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ file, { start, end })) as ReadableStream<Uint8Array>, {
    status: r ? 206 : 200,
    headers: { ...headers, "Content-Length": String(end - start + 1), ...(r ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}) },
  });
}

const bucket = () => new GridFSBucket(db, { bucketName: "private_files" });

export async function savePrivateFile(file: File, meta: { ownerId: string; orderId: string; kind: "payment_proof" }) {
  const { buf, contentType } = await readImage(file);
  const id = new ObjectId();
  await new Promise<void>((resolve, reject) => {
    const up = bucket().openUploadStreamWithId(id, `${meta.kind}-${meta.orderId}`, { metadata: { ...meta, contentType } });
    up.on("finish", () => resolve()).on("error", reject);
    up.end(buf);
  });
  return id.toHexString();
}

export async function readPrivateFile(id: string) {
  if (!ObjectId.isValid(id)) return null;
  const oid = new ObjectId(id);
  const f = await db.collection("private_files.files").findOne({ _id: oid });
  if (!f) return null;
  const chunks: Buffer[] = [];
  for await (const c of bucket().openDownloadStream(oid)) chunks.push(c as Buffer);
  return { buf: Buffer.concat(chunks), contentType: f.metadata?.contentType as string, ownerId: f.metadata?.ownerId as string };
}

const key = () => {
  const s = process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is required for signed file links");
  return createHmac("sha256", s).update("private-file-links").digest();
};

/** Short-lived link; the file route still checks the viewer's session and role. */
export function signFileUrl(id: string, ttlSeconds = 600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", key()).update(`${id}.${exp}`).digest("base64url");
  return `/api/files/${id}?exp=${exp}&sig=${sig}`;
}

export function verifyFileSig(id: string, exp: string, sig: string) {
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  const expected = createHmac("sha256", key()).update(`${id}.${exp}`).digest();
  const given = Buffer.from(sig, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
