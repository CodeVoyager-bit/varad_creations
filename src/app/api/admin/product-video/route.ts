import { revalidateTag } from "next/cache";
import { actorOf, adminOrNull } from "@/lib/session";
import { addProductVideo } from "@/server/catalog-admin";
import { AppError } from "@/server/core";
import { TAGS } from "@/server/storefront";

/** A product video and its preview picture. A route, not a server action: those refuse bodies over a few megabytes. */
export async function POST(req: Request) {
  const user = await adminOrNull();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  try {
    const fd = await req.formData();
    await addProductVideo(actorOf(user), String(fd.get("id") ?? ""), fd.get("file") as File, fd.get("poster") as File);
    revalidateTag(TAGS.catalog, { expire: 0 });
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[product video]", (e as Error)?.message);
    return Response.json({ error: "The video could not be saved. Please try again." }, { status: 500 });
  }
}
