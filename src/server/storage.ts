import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { GridFSBucket, ObjectId } from "mongodb";
import sharp from "sharp";
import { db } from "@/lib/db";
import { AppError } from "./core";

/**
 * Public product/brand/banner/logo images: WebP files in UPLOADS_DIR, served by app/uploads.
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

export async function savePublicImage(file: File, folder: (typeof FOLDERS)[number]) {
  const { buf } = await readImage(file);
  const out = await processImage(buf, folder);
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
  const buf = await readFile(path.join(uploadsDir(), name)).catch(() => null);
  return buf && { buf, contentType: m[2] === "jpg" ? "image/jpeg" : `image/${m[2]}` };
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
