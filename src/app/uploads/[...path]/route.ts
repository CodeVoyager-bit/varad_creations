import { readPublicImage, videoResponse } from "@/server/storage";

/** Public photos and product videos. `public/` only serves files that existed at build time, so uploads need a route. */
export async function GET(req: Request, { params }: RouteContext<"/uploads/[...path]">) {
  const name = (await params).path.join("/");
  const f = await readPublicImage(name);
  if (!f) return (await videoResponse(name, req.headers.get("range"))) ?? new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.buf), {
    headers: { "Content-Type": f.contentType, "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
