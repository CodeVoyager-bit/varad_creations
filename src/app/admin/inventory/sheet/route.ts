import { requireAdmin } from "@/lib/session";
import { stockSheet } from "@/server/stock-sheet";

export async function GET() {
  await requireAdmin();
  return new Response(await stockSheet(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="varad-stock-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
