"use client";
import Image, { getImageProps } from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProductVideo } from "@/lib/types";
import { PackArt, PackMorph } from "./product-card";
import { cx, Icon } from "./ui";

/** A photo, or (with a poster) a video. */
type Item = { src: string; alt: string; poster?: string };

/** A sideways swipe of a finger moves by one. `wasSwipe()` tells the click that follows it that it was no tap. */
function useSwipe(step: (by: 1 | -1) => void, enabled: boolean) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    wasSwipe() {
      const was = swiped.current;
      swiped.current = false;
      return was;
    },
    handlers: {
      onPointerDown(e: React.PointerEvent) {
        swiped.current = false;
        from.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
      },
      onPointerUp(e: React.PointerEvent) {
        const start = from.current;
        from.current = null;
        if (!start || !enabled) return;
        const dx = e.clientX - start.x;
        if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(e.clientY - start.y)) {
          swiped.current = true;
          step(dx < 0 ? 1 : -1);
        }
      },
      onPointerCancel() {
        from.current = null;
      },
    },
  };
}

function Video({ item, className, autoPlay }: { item: Item; className: string; autoPlay?: boolean }) {
  const poster = getImageProps({ src: item.poster!, alt: "", width: 1080, height: 1080 }).props.src;
  // nothing but the preview picture is fetched until it is played
  return <video key={item.src} src={item.src} poster={poster} controls playsInline autoPlay={autoPlay} preload="none" aria-label={item.alt} className={cx("absolute inset-0 size-full bg-ink-900 object-contain", className)} />;
}

function Thumbs({ items, at, go, className }: { items: Item[]; at: number; go: (to: number) => void; className?: string }) {
  const strip = useRef<HTMLUListElement>(null);
  // a swipe can pass the strip's edge: bring the shown one into view
  useEffect(() => {
    const ul = strip.current;
    const li = ul?.children[at] as HTMLElement | undefined;
    if (ul && li) ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.clientWidth) / 2 });
  }, [at]);
  if (items.length < 2) return null;
  return (
    <ul ref={strip} className={cx("relative flex gap-2 overflow-x-auto", className)} aria-label="Product photos and videos">
      {items.map((im, k) => (
        <li key={im.src}>
          <button type="button" onClick={() => go(k)} aria-current={k === at} aria-label={im.poster ? `Show video: ${im.alt}` : `Show photo ${k + 1}`} className={cx("relative block size-16 cursor-pointer overflow-hidden rounded-xl border-2 bg-[var(--color-tile)]", k === at ? "border-burgundy-600" : "border-cream-300")}>
            <Image src={im.poster ?? im.src} alt="" fill sizes="64px" className={im.poster ? "object-cover" : "object-contain p-1 mix-blend-multiply"} />
            {im.poster && <PlayMark />}
          </button>
        </li>
      ))}
    </ul>
  );
}

export const PlayMark = () => (
  <span aria-hidden className="absolute inset-0 m-auto grid size-7 place-items-center rounded-full bg-ink-900/70 text-white">
    <Icon name="play" className="size-4" />
  </span>
);

/**
 * The product page's photos, then its videos. A tap opens them full screen to browse and zoom, a finger swipes
 * between them. Nothing zooms on hover: the owner found that annoying in the other shop.
 */
export function Gallery({ id, images, labels, videos, name, brand }: { id: string; images: string[]; labels: string[]; videos: ProductVideo[]; name: string; brand: string }) {
  const photos: Item[] = [...images.map((src) => ({ src, alt: `${brand} ${name} pack` })), ...labels.map((src, i) => ({ src, alt: `${brand} ${name} label ${i + 1}` }))];
  // a product never opens on a video, so without a photo they wait
  const all = photos.length ? [...photos, ...videos.map((v, i) => ({ src: v.src, poster: v.poster, alt: `${brand} ${name} video${videos.length > 1 ? ` ${i + 1}` : ""}` }))] : [];
  const [picked, setPicked] = useState(0);
  const [viewing, setViewing] = useState(false);
  const i = Math.min(picked, Math.max(0, all.length - 1));
  const go = (to: number) => setPicked(Math.min(all.length - 1, Math.max(0, to)));
  const swipe = useSwipe((by) => go(i + by), !all[i]?.poster);
  if (!all.length)
    return (
      <div>
        <div className="mx-auto aspect-[4/3] overflow-hidden rounded-[1.75rem] bg-white ring-1 ring-cream-300/70 sm:aspect-square">
          <PackArt name={name} brand={brand} className="size-full" />
        </div>
        <p className="mt-2 text-xs text-ink-500">Illustration — product and label photos will be added.</p>
      </div>
    );
  const item = all[i];
  return (
    <div>
      <PackMorph id={id}>
        <div data-gallery {...swipe.handlers} className="relative aspect-[4/3] touch-pan-y touch-pinch-zoom overflow-hidden rounded-3xl bg-[var(--color-tile)] sm:aspect-square">
          {item.poster ? (
            <Video item={item} className="" />
          ) : (
            <>
              <Image key={item.src} src={item.src} alt={item.alt} fill loading="eager" fetchPriority="high" sizes="(max-width:768px) 100vw, 520px" className="animate-[fade-in_300ms_ease-out] object-contain p-8 mix-blend-multiply" />
              <button type="button" onClick={() => swipe.wasSwipe() || setViewing(true)} aria-label={`Open photo ${i + 1} of ${all.length} full screen`} className="absolute inset-0 cursor-zoom-in rounded-3xl focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-burgundy-600" />
              {all.length > 1 && (
                <span aria-hidden className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink-900/65 px-2.5 py-1 text-xs font-semibold tabular-nums text-white">
                  {i + 1} / {all.length}
                </span>
              )}
              <span aria-hidden className="pointer-events-none absolute bottom-3 right-3 grid size-9 place-items-center rounded-full bg-white/90 text-ink-700 shadow-sm">
                <Icon name="zoomIn" className="size-5" />
              </span>
            </>
          )}
        </div>
      </PackMorph>
      <Thumbs items={all} at={i} go={go} className="mt-2" />
      {viewing && <Viewer items={all} at={i} go={go} onClose={() => setViewing(false)} />}
    </div>
  );
}

const ROUND = "grid size-11 cursor-pointer place-items-center rounded-full text-ink-900 hover:bg-cream-200";
const ARROW = "absolute top-1/2 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white/90 text-ink-900 shadow-md ring-1 ring-black/10 hover:bg-cream-100";

/** Full screen: swipe, arrows or thumbnails to browse; a tap on the photo, or the button, zooms in there and lets you drag around. */
function Viewer({ items, at, go, onClose }: { items: Item[]; at: number; go: (to: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  // where in the photo the tap was, as shares of its size: the zoomed view opens centred there
  const focus = useRef({ x: 0.5, y: 0.5 });
  const item = items[at];
  const show = (to: number) => {
    setZoomed(false);
    go(to);
  };
  const swipe = useSwipe((by) => show(at + by), !zoomed && !item.poster);
  useEffect(() => dialog.current?.showModal(), []);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    el.scrollLeft = zoomed ? focus.current.x * el.scrollWidth - el.clientWidth / 2 : 0;
    el.scrollTop = zoomed ? focus.current.y * el.scrollHeight - el.clientHeight / 2 : 0;
  }, [zoomed]);
  const flip = (x = 0.5, y = 0.5) => {
    focus.current = { x, y };
    setZoomed(!zoomed);
  };
  return (
    <dialog
      ref={dialog}
      aria-label={`${item.alt}, ${at + 1} of ${items.length}`}
      onClose={onClose}
      onKeyDown={(e) => {
        // zoomed in, the arrow keys move around the photo; on a video they are its own
        if (zoomed || e.target instanceof HTMLVideoElement) return;
        if (e.key === "ArrowLeft") show(at - 1);
        if (e.key === "ArrowRight") show(at + 1);
      }}
      className="photo-viewer"
    >
      <div className="flex items-center justify-between px-2 pb-1.5 pt-[calc(0.375rem+var(--safe-top))]">
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className={ROUND}>
          <Icon name="close" className="size-6" />
        </button>
        <span aria-hidden className="text-sm font-semibold tabular-nums">
          {at + 1} / {items.length}
        </span>
        {item.poster ? (
          <span className="size-11" />
        ) : (
          <button type="button" onClick={() => flip()} aria-label={zoomed ? "Zoom out" : "Zoom in"} className={ROUND}>
            <Icon name={zoomed ? "zoomOut" : "zoomIn"} className="size-6" />
          </button>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={stage} {...swipe.handlers} className={cx("absolute inset-0 touch-pinch-zoom touch-pan-y", zoomed ? "touch-pan-x overflow-auto" : "overflow-hidden")}>
          {item.poster ? (
            <Video item={item} className="" autoPlay />
          ) : (
            <div
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                if (!swipe.wasSwipe()) flip((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
              }}
              className={cx("relative", zoomed ? "size-[250%] cursor-zoom-out" : "size-full cursor-zoom-in")}
            >
              {/* a bigger file once zoomed in */}
              <Image key={item.src} src={item.src} alt={item.alt} fill loading="eager" sizes={zoomed ? "200vw" : "100vw"} draggable={false} className="select-none object-contain" />
            </div>
          )}
        </div>
        {!zoomed && at > 0 && (
          <button type="button" onClick={() => show(at - 1)} aria-label="Previous" className={cx(ARROW, "left-2.5")}>
            <Icon name="back" />
          </button>
        )}
        {!zoomed && at < items.length - 1 && (
          <button type="button" onClick={() => show(at + 1)} aria-label="Next" className={cx(ARROW, "right-2.5")}>
            <Icon name="chevron" />
          </button>
        )}
      </div>
      {/* a phone turned sideways gives the height to the photo */}
      <Thumbs items={items} at={at} go={show} className="p-3 pb-[calc(0.75rem+var(--safe-bottom))] [justify-content:safe_center] [@media(max-height:480px)]:hidden" />
    </dialog>
  );
}
