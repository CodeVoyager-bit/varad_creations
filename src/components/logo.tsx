import Image from "next/image";
import Link from "next/link";
import { markShapes, tileSvg } from "@/lib/brand";

/** The V-shaped namkeen cone on its own, or as the app icon (`tile`). Decorative: the name is always next to it. */
export function Mark({ tile, className }: { tile?: boolean; className?: string }) {
  if (tile) return <span aria-hidden className={className} dangerouslySetInnerHTML={{ __html: tileSvg() }} />;
  return <svg aria-hidden viewBox="0 0 64 64" className={className} dangerouslySetInnerHTML={{ __html: markShapes() }} />;
}

/** The shop's logo; an image uploaded in Admin → Settings takes its place. */
export function Logo({ name, logoUrl }: { name: string; logoUrl?: string }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2" aria-label={`${name} home`}>
      {logoUrl ? (
        <Image src={logoUrl} alt={name} width={160} height={40} className="h-9 w-auto object-contain" priority />
      ) : (
        <>
          <Mark className="size-10 shrink-0" />
          <span className="flex flex-col leading-none">
            <span className="whitespace-nowrap font-brand text-[21px] font-bold leading-none text-burgundy-700">{name}</span>
            <span className="mt-1 text-[9px] font-semibold tracking-[0.14em] text-ink-500">INDORI NAMKEEN &amp; MORE</span>
          </span>
        </>
      )}
    </Link>
  );
}
