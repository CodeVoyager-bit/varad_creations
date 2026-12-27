"use client";
import { useEffect, useId, useRef, useState } from "react";
import { cx, Icon } from "./ui";

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 4 * 1024 * 1024; // matches the server
const MAX_EDGE = 2000; // the biggest the server keeps

/** Phone cameras take 3 to 12 MB photos: made smaller here, they upload quickly and fit the limit. */
async function shrink(file: File) {
  // a PNG or WebP may be see-through, which a JPEG can't be, so one that fits is left as it is
  if (file.size <= (file.type === "image/jpeg" ? 900 * 1024 : MAX_BYTES)) return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  return blob && blob.size < file.size ? new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" }) : file;
}
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/**
 * Upload control: a real button plus drag-and-drop, with a preview of the current image and of
 * what's been picked. The native file input stays in the form (by `name`), so server actions
 * receive the file exactly as before. The server still re-checks type and size.
 */
export function ImagePicker({
  name,
  current,
  multiple,
  required,
  label = "Choose image",
  hint = "JPEG, PNG or WebP",
  camera,
  onFiles,
}: {
  name?: string;
  current?: string;
  multiple?: boolean;
  required?: boolean;
  label?: string;
  hint?: string;
  /** The main button opens the phone's camera; a second one offers the photos already on it. */
  camera?: boolean;
  /** called with the picked files (for upload-on-pick flows) */
  onFiles?: (files: File[]) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; url: string }[]>([]);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);

  const clear = () => {
    setPicked((p) => (p.forEach((x) => URL.revokeObjectURL(x.url)), []));
    setError("");
    if (input.current) input.current.value = "";
  };

  // a successful form submit resets the form; follow it
  useEffect(() => {
    const form = input.current?.form;
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);

  async function take(list: FileList | null) {
    const el = input.current!;
    const chosen = [...(list ?? [])];
    el.setCustomValidity("One moment, the photo is still being made ready."); // not sent half done
    const files = await Promise.all(chosen.map((f) => (ACCEPT.includes(f.type) ? shrink(f) : f)));
    el.setCustomValidity("");
    if (files.some((f, i) => f !== chosen[i])) {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      el.files = dt.files;
    }
    const bad = files.find((f) => !ACCEPT.includes(f.type) || f.size > MAX_BYTES);
    if (bad) {
      clear();
      return setError(!ACCEPT.includes(bad.type) ? `“${bad.name}” isn’t a JPEG, PNG or WebP image.` : `“${bad.name}” is ${kb(bad.size)} — the limit is 4 MB.`);
    }
    setError("");
    setPicked((p) => (p.forEach((x) => URL.revokeObjectURL(x.url)), files.map((file) => ({ file, url: URL.createObjectURL(file) }))));
    if (files.length) onFiles?.(files);
  }

  const open = (from?: "camera") => {
    const el = input.current!;
    if (from) el.setAttribute("capture", "environment");
    else el.removeAttribute("capture");
    el.click();
  };
  const preview = picked[0]?.url ?? current;
  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!input.current || !e.dataTransfer.files.length) return;
          const dt = new DataTransfer();
          [...e.dataTransfer.files].slice(0, multiple ? 12 : 1).forEach((f) => dt.items.add(f));
          input.current.files = dt.files;
          take(dt.files);
        }}
        className={cx("flex items-center gap-3 rounded-2xl border-2 border-dashed p-3 transition-colors", over ? "border-burgundy-500 bg-burgundy-50" : "border-cream-300 bg-cream-50")}
      >
        <span className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-cream-300">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob/remote preview, not a page image
            <img src={preview} alt="" className="size-full object-contain" />
          ) : (
            <Icon name={camera ? "camera" : "upload"} className="size-6 text-ink-500" />
          )}
          {picked.length > 1 && <span className="absolute bottom-0.5 right-0.5 rounded-md bg-ink-900 px-1 text-[11px] font-bold text-white">+{picked.length - 1}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => open(camera ? "camera" : undefined)}
              aria-describedby={`${id}-hint`}
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-ink-900 px-4 text-sm font-semibold text-white transition-[transform,background-color] hover:bg-ink-700 active:scale-[0.98] motion-reduce:active:scale-100"
            >
              <Icon name={camera ? "camera" : "upload"} className="size-4" />
              {picked.length && camera ? "Take again" : picked.length ? (multiple ? "Choose different photos" : "Choose another") : current ? "Replace image" : label}
            </button>
            {camera && !picked.length && (
              <button type="button" onClick={() => open()} className="inline-flex h-11 cursor-pointer items-center rounded-xl px-3 text-sm font-semibold text-burgundy-700 hover:bg-cream-200">
                Gallery
              </button>
            )}
            {picked.length > 0 && (
              <button type="button" onClick={clear} className="inline-flex h-11 cursor-pointer items-center rounded-xl px-3 text-sm font-semibold text-ink-700 hover:bg-cream-200">
                Clear
              </button>
            )}
          </span>
          {/* wraps anywhere: a one-line hint stretched whole forms past a phone's width */}
          <span id={`${id}-hint`} className="mt-1 block text-xs text-ink-500 [overflow-wrap:anywhere]" aria-live="polite">
            {picked.length ? `${picked.length === 1 ? picked[0].file.name : `${picked.length} photos`} · ${kb(picked.reduce((a, x) => a + x.file.size, 0))} — ready to upload` : camera ? hint : `${hint} · or drop ${multiple ? "files" : "a file"} here`}
          </span>
        </span>
        <input
          ref={input}
          id={id}
          type="file"
          name={name}
          accept={ACCEPT.join(",")}
          multiple={multiple}
          required={required}
          onChange={(e) => take(e.target.files)}
          className="sr-only"
          tabIndex={-1}
          aria-label={label}
        />
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs font-medium text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}
