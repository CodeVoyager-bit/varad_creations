import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { reissueInviteA, revokeBatchA } from "@/app/actions/admin";
import { ActionButton, ActionForm, Disclosure, InviteLink, QuickPick } from "@/components/admin-ui";
import { StatusBadges } from "@/components/order-bits";
import { Badge, Button, ButtonLink, Card, fmtDate, fmtPhone, Input } from "@/components/ui";
import { C, plain } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { siteUrl } from "@/lib/site";
import { currentInvite } from "@/server/delivery";

export const metadata = { title: "Delivery batch" };

export default async function Batch({ params }: PageProps<"/admin/delivery/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const b = ObjectId.isValid(id) ? await C.deliveryBatches.findOne({ _id: new ObjectId(id) }) : null;
  if (!b) notFound();
  const [orders, invite] = await Promise.all([
    C.orders.find({ _id: { $in: b.orderIds } }).toArray(),
    currentInvite(b._id),
  ]);
  const active = ["assigned", "in_progress"].includes(b.status);
  const pickedUp = b.status === "in_progress" && (!invite || !!invite.openedAt); // a link made since then can still go to anyone
  const codDue = orders.filter((o) => o.paymentMethod === "cod" && o.paymentStatus === "cod_due").reduce((a, o) => a + o.pricing.totalPaise, 0);
  const collected = orders.filter((o) => o.cod && o.delivery.batchId?.equals(b._id)).reduce((a, o) => a + o.cod!.collectedPaise, 0);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/admin/delivery" className="mb-0 flex min-h-11 w-fit items-center text-sm font-semibold text-burgundy-700">
        ← Delivery
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Batch {b.code}</h1>
        <Badge tone={b.status === "completed" ? "good" : b.status === "revoked" ? "bad" : "info"}>{b.status.replace("_", " ")}</Badge>
      </div>
      <Card className="space-y-2 p-4 text-sm">
        <div>
          <p className="text-lg font-semibold break-words text-ink-900">{b.partnerName}</p>
          <p>
            <a href={`tel:+${b.partnerPhone.replace(/\D/g, "")}`} className="inline-flex min-h-11 items-center font-semibold text-burgundy-700 md:min-h-0">
              {fmtPhone(b.partnerPhone)}
            </a>{" "}
            · {b.partnerType === "temporary" ? "temporary partner" : "our staff"}
          </p>
        </div>
        <p>
          Cash still to collect: <b>{rupees(codDue)}</b> · collected: <b>{rupees(collected)}</b>
        </p>
        {b.passedOn?.map((x, i) => (
          <p key={i} className="text-ink-500">
            Before: {x.name} ({fmtPhone(x.phone)}), until {fmtDate(x.at)}
          </p>
        ))}
        {active && b.partnerType === "temporary" && (
          <section aria-labelledby="link" className="space-y-3 rounded-xl border border-cream-300 p-3">
            <div>
              <h2 id="link" className="text-base font-semibold text-ink-900">
                Delivery link
              </h2>
              <p className="text-ink-500">
                {invite ? `Works until ${fmtDate(b.accessExpiresAt)}, or until everything is delivered. ${invite.openedAt ? `Opened ${fmtDate(invite.openedAt)}.` : "Not opened yet."}` : "The access time is over. Make a new link to give 8 more hours."}
              </p>
            </div>
            {invite?.token && <InviteLink link={`${siteUrl}/delivery/join#${invite.token}`} name={b.partnerName} phone={b.partnerPhone} until={fmtDate(b.accessExpiresAt)} fixed={pickedUp} />}
            {pickedUp && <p className="text-ink-700">{b.partnerName} has picked up the parcels, so this link is only for them. Someone else delivering the rest? Make a new link and send it to that person.</p>}
            <ActionButton
              block
              variant="secondary"
              action={reissueInviteA.bind(null, String(b._id))}
              confirm={{ title: "Make a new link?", body: `The old link stops working and ${b.partnerName} is signed out. Send the new link to whoever delivers now.`, yes: "Make a new link", no: "Keep this one" }}
            >
              Make a new link
            </ActionButton>
          </section>
        )}
        {active && (
          <Disclosure block label="Take the batch back" draft={`revoke:${b._id}`} variant="ghost">
            <ActionForm draft={`revoke:${b._id}`} action={revokeBatchA.bind(null, String(b._id))} confirm={{ title: "Take this batch back?", body: "The link stops working, and orders not picked up yet go back to “ready for dispatch”.", yes: "Take it back", danger: true }} className="flex flex-wrap gap-2">
              <QuickPick name="reason" options={["Partner unavailable", "Wrong batch", "Link shared by mistake"]} />
              <Input name="reason" placeholder="Reason" />
              <Button size="sm" variant="danger">
                Take it back
              </Button>
            </ActionForm>
          </Disclosure>
        )}
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">Orders</h2>
        <ul className="divide-y divide-cream-100">
          {plain(orders).map((o) => (
            <li key={o._id} className="flex items-center gap-3 py-3 text-sm">
              <Link href={`/admin/orders/${o._id}`} className="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-3">
                <span className="block min-w-0">
                  <b className="text-burgundy-700">#{o.number}</b>
                  <span className="block break-words">
                    {o.address.name} · {o.address.pincode}
                  </span>
                </span>
                <span className="mt-1.5 block md:mt-0">
                  <StatusBadges o={o} />
                </span>
              </Link>
              <ButtonLink size="sm" variant="secondary" href={`/admin/orders/${o._id}/packing`} className="shrink-0">
                <span className="sr-only">#{o.number}: </span>Packing slip
              </ButtonLink>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
