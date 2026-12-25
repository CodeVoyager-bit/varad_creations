import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { C, client, db } from "@/lib/db";
import { addProductVideo, removeProductVideo } from "@/server/catalog-admin";
import type { Actor } from "@/server/core";
import { byteRange, dropPlace, isHevc, videoExt, videoResponse, VIDEOS_ON } from "@/server/storage";

const admin: Actor = { id: "a", role: "admin", name: "Admin" };
const dir = mkdtempSync(path.join(tmpdir(), "varad-video-"));
const product = new ObjectId();
const id = product.toHexString();
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(1000, 7)]);
const video = (b: Buffer = mp4) => new File([new Uint8Array(b)], "v.mp4", { type: "video/mp4" });
let poster: File;

beforeAll(async () => {
  if (!db.databaseName.endsWith("_test")) throw new Error(`refusing to drop ${db.databaseName}`);
  process.env.UPLOADS_DIR = dir;
  await db.dropDatabase();
  await db.collection("products").insertOne({ _id: product, slug: "sev", images: [] });
  poster = new File([new Uint8Array(await sharp({ create: { width: 40, height: 40, channels: 3, background: "red" } }).jpeg().toBuffer())], "p.jpg", { type: "image/jpeg" });
});
afterAll(() => client.close());
const videos = async () => (await C.products.findOne({ _id: product }))!.videos ?? [];
const files = () => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.includes("."));

it("knows a video by its own bytes and reads the ranges players ask for", () => {
  expect(videoExt(mp4)).toBe("mp4");
  expect(videoExt(Buffer.from("....ftypqt  ...."))).toBe("mov");
  expect(videoExt(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toBe("webm");
  expect(videoExt(Buffer.from("<html><script>alert(1)"))).toBeNull();
  // the format is read from the file's index only: the same letters among the pictures mean nothing
  const box = (name: string, body: string) => Buffer.concat([Buffer.from([0, 0, 0, 8 + body.length]), Buffer.from(name + body)]);
  expect(isHevc(Buffer.concat([mp4.subarray(0, 24), box("mdat", "..hvc1.."), box("moov", "..avc1..")]))).toBe(false);
  expect(isHevc(Buffer.concat([mp4.subarray(0, 24), box("mdat", "..avc1.."), box("moov", "..hvc1..")]))).toBe(true);
  expect(isHevc(mp4)).toBe(false);
  // the place it was filmed goes; everything else stays byte for byte where it was
  const phone = Buffer.concat([mp4.subarray(0, 24), box("moov", `${box("trak", `${box("tkhd", "track")}${box("meta", "+18.5204+073.8567/")}`)}${box("udta", "..xyz+18.5204+073.8567/")}`), box("mdat", "udta+pictures")]);
  const cleaned = dropPlace(Buffer.from(phone));
  expect(cleaned.length).toBe(phone.length);
  expect(cleaned.includes("+18.5204")).toBe(false);
  expect(cleaned.includes("track")).toBe(true);
  expect(cleaned.subarray(-13).toString()).toBe("udta+pictures");
  expect(byteRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
  expect(byteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
  expect(byteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
  expect(byteRange("bytes=0-500", 100)).toEqual({ start: 0, end: 99 });
  expect(byteRange("bytes=100-", 100)).toBe("bad");
  expect(byteRange(null, 100)).toBeNull();
});

it.runIf(VIDEOS_ON)("adds up to three after a photo, streams them, and removing one deletes its files", async () => {
  await expect(addProductVideo(admin, id, video(), poster)).rejects.toThrow("Add a photo first");
  await C.products.updateOne({ _id: product }, { $set: { images: ["/uploads/products/x.webp"] } });
  await expect(addProductVideo(admin, id, video(Buffer.from("not a video at all")), poster)).rejects.toThrow("Only MP4");
  await expect(addProductVideo(admin, id, video(), video())).rejects.toThrow(); // a preview that is no picture: nothing is kept
  expect(files()).toEqual([]);

  const added = await Promise.allSettled([1, 2, 3, 4].map(() => addProductVideo(admin, id, video(), poster)));
  expect(added.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  expect(await videos()).toHaveLength(3);
  expect(files()).toHaveLength(6); // three videos and their pictures; the fourth left nothing behind

  const [first] = await videos();
  const name = first.src.replace("/uploads/", "");
  const part = (await videoResponse(name, "bytes=4-7"))!;
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, `bytes 4-7/${mp4.length}`, "ftyp"]);
  expect((await videoResponse(name, "bytes=99999-"))!.status).toBe(416);
  expect((await (await videoResponse(name, null))!.arrayBuffer()).byteLength).toBe(mp4.length);
  expect(await videoResponse("products/../../etc/passwd", null)).toBeNull();

  await removeProductVideo(admin, id, first.src);
  expect(await videos()).toHaveLength(2);
  expect(files()).toHaveLength(4);
  await expect(removeProductVideo(admin, id, first.src)).rejects.toThrow("already removed");
});
