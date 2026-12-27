import Image from "next/image";
import Link from "next/link";
import { markShapes, tileSvg } from "@/lib/brand";

/** The V in its ring of leaves, or as the app icon (`tile`). Decorative: the name is always next to it. */
export function Mark({ tile, className }: { tile?: boolean; className?: string }) {
  if (tile) return <span aria-hidden className={className} dangerouslySetInnerHTML={{ __html: tileSvg() }} />;
  return <svg aria-hidden viewBox="0 0 64 64" className={className} dangerouslySetInnerHTML={{ __html: markShapes() }} />;
}

/** The whole round logo with the lettering, where there is room for it. */
export const RoundLogo = ({ name, className }: { name: string; className?: string }) => <Image src="/brand/varad-round.svg" alt={name} width={400} height={400} className={className} loading="eager" />;

/** The shop's logo; an image uploaded in Admin → Settings takes its place. */
export function Logo({ name, logoUrl }: { name: string; logoUrl?: string }) {
  return (
    <Link href="/" className="inline-flex min-w-0 items-center gap-2" aria-label={`${name} home`}>
      {logoUrl ? (
        <Image src={logoUrl} alt={name} width={160} height={40} className="h-9 w-auto object-contain" preload />
      ) : (
        <Image src="/brand/varad-logo.svg" alt="" width={147} height={44} className="h-9 w-auto object-contain md:h-11" preload />
      )}
    </Link>
  );
}
