import { connection } from "next/server";
import { db } from "@/lib/db";

/** For an uptime monitor: 200 when the shop and its database answer, 503 when the database doesn't. */
export async function GET() {
  await connection();
  try {
    await db.command({ ping: 1 }, { timeoutMS: 3000 });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
