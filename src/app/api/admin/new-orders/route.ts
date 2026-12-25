import { adminOrNull } from "@/lib/session";
import { waitingOrders } from "@/server/orders";

/** Polled by the new-order alert while Admin is open (private, no-store: see next.config.ts). */
export async function GET() {
  if (!(await adminOrNull())) return Response.json({ error: "Please sign in." }, { status: 401 });
  return Response.json(await waitingOrders());
}
