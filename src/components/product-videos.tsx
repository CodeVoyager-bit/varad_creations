"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { removeProductVideoA } from "@/app/actions/admin";
import type { ProductVideo } from "@/lib/types";
import { ActionButton } from "./admin-ui";
import { PlayMark } from "./product-gallery";
import { Button, Icon, Notice } from "./ui";

const LONGEST_SECONDS = 60;

const once = (v: HTMLVideoElement, event: string) =>
  new Promise<void>((resolve, reject) => {
    v.addEventListener(event, () => resolve(), { once: true });
    v.addEventListener("error", () => reject(Error("unplayable")), { once: true });
  });

/** A still for the preview, and the length. A file this browser can't play fails here, before anything is sent. */
async function stillFrom(file: File) {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  try {
    const loaded = once(v, "loadeddata");
    v.src = url;
    v.load(); // iPhones fetch nothing until told to
    await loaded;
    if (!Number.isFinite(v.duration)) {
      // a WebM recorded in a browser has no length until it is read to the end
      const end = once(v, "seeked");
      v.currentTime = 1e9;
      await end;
    }
    const seconds = v.duration;
    const seeked = once(v, "seeked");
    v.currentTime = Math.min(1, seconds / 3);
    await seeked;
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!poster || !v.videoWidth) throw Error("no picture");
    return { poster, seconds };
  } finally {
    v.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** XHR, not fetch: a phone on mobile data can take a minute over this, so it shows how far it is. */
function send(form: FormData, onProgress: (percent: number) => void) {
  return new Promise<{ ok: boolean; error?: string }>((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/admin/product-video");
    x.responseType = "json";
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => resolve(x.status === 201 ? { ok: true } : { ok: false, error: x.response?.error ?? "The video could not be uploaded. Please try again." });
    x.onerror = () => resolve({ ok: false, error: "No connection. Check your internet and try again." });
    x.send(form);
  });
}

export function ProductVideos({ productId, videos, hasPhoto, max, maxMb }: { productId: string; videos: ProductVideo[]; hasPhoto: boolean; max: number; maxMb: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; good?: boolean } | null>(null);
  const full = videos.length >= max;

  async function add(file: File): Promise<{ text: string; good?: boolean }> {
    if (file.size > maxMb * 1024 * 1024) return { text: `This video is ${Math.ceil(file.size / 1024 / 1024)} MB. The limit is ${maxMb} MB: trim it on the phone first.` };
    setBusy("Checking the video…");
    const still = await stillFrom(file).catch(() => null);
    if (!still) return { text: "This video can’t be played in a web browser. Choose an MP4 video." };
    if (still.seconds > LONGEST_SECONDS + 0.5) return { text: `Videos can be up to a minute long. This one is ${Math.round(still.seconds)} seconds: trim it on the phone first.` };
    const fd = new FormData();
    fd.set("id", productId);
    fd.set("file", file);
    fd.set("poster", new File([still.poster], "poster.jpg", { type: "image/jpeg" }));
    setBusy("Uploading… 0%");
    const r = await send(fd, (p) => setBusy(p < 100 ? `Uploading… ${p}%` : "Saving…"));
    if (!r.ok) return { text: r.error! };
    router.refresh();
    return { text: "Video added. It shows after the photos.", good: true };
  }

  return (
    <div className="space-y-3">
      {videos.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {videos.map((v, i) => (
            <li key={v.src} className="w-28 space-y-1 text-center">
              <a href={v.src} target="_blank" rel="noopener" aria-label={`Play video ${i + 1}`} className="relative block size-28 overflow-hidden rounded-xl border border-cream-300 bg-ink-900">
                <Image src={v.poster} alt="" fill sizes="112px" className="object-cover" />
                <PlayMark />
              </a>
              <ActionButton size="sm" variant="ghost" action={removeProductVideoA.bind(null, productId, v.src)} confirm={{ title: "Remove this video?", body: "Its file is deleted, so adding it back means uploading it again.", yes: "Remove", danger: true }}>
                Remove
              </ActionButton>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        aria-label="Add a video"
        tabIndex={-1}
        className="sr-only"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setNote(null);
          setNote(await add(file));
          setBusy("");
          if (input.current) input.current.value = ""; // the same file can be picked again
        }}
      />
      <Button type="button" size="sm" disabled={!hasPhoto || full || !!busy} onClick={() => input.current?.click()}>
        <Icon name="upload" className="size-4" /> {busy || (videos.length ? "Add another video" : "Add a video")}
      </Button>
      <p className="text-xs text-ink-500">
        {!hasPhoto ? "Add a photo first. Videos come after the photos." : full ? `That’s the most: ${max} videos. Remove one to add another.` : `Up to ${max} videos, a minute each. MP4, MOV or WebM, up to ${maxMb} MB. ${busy ? "Keep this page open until it’s done." : ""}`}
      </p>
      {note && <Notice tone={note.good ? "good" : "bad"}>{note.text}</Notice>}
    </div>
  );
}
