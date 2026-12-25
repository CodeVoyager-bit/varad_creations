import { readPublicImage } from "@/server/storage";

/** Public photos. `public/` only serves files that existed at build time, so uploads need a route. */
export async function GET(_req: Request, { params }: RouteContext<"/uploads/[...path]">) {
  const f = await readPublicImage((await params).path.join("/"));
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.buf), {
    headers: { "Content-Type": f.contentType, "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
