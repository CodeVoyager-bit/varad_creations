import { pauseShopA, saveSettingsA } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin-ui";
import { ImagePicker } from "@/components/image-picker";
import { Button, Card, Field, Input, Notice, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/session";
import { launchGaps, pauseNotice } from "@/lib/settings-defaults";
import { canSendCodes, otpMode } from "@/server/otp";
import { loadSettings } from "@/server/settings";

export const metadata = { title: "Settings" };

const rs = (p: number) => (p / 100).toFixed(2);

export default async function Settings() {
  await requireAdmin();
  const s = await loadSettings();
  const gaps = launchGaps(s);
  const integrations: [string, boolean, string][] = [
    ["OTP (MiniMoth)", otpMode === "minimoth", otpMode === "dev-console" ? "development: codes printed in server log" : otpMode === "unconfigured" ? "MINIMOTH_API_KEY missing — registration & password reset are disabled" : "configured"],
    ["Delivery code by WhatsApp or SMS", canSendCodes(), process.env.MINIMOTH_HOOK_URL && process.env.MINIMOTH_HOOK_TOKEN ? "configured: sent when the partner picks up the parcels" : canSendCodes() ? "development: codes printed in server log" : "MINIMOTH_HOOK_URL and MINIMOTH_HOOK_TOKEN missing — customers see the code only on their order page"],
    ["Image storage", true, process.env.UPLOADS_DIR ? "on this server" : "development: saved to public/uploads"],
    ["Address lookup", true, process.env.GEOCODER_URL ? `custom: ${new URL(process.env.GEOCODER_URL).host}` : "public OpenStreetMap Nominatim (low volume only)"],
    ["Scheduled jobs", !!process.env.CRON_SECRET, process.env.CRON_SECRET ? "CRON_SECRET set" : "CRON_SECRET missing — cron endpoint refuses requests"],
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Business settings</h1>
      {gaps.length > 0 && (
        <Notice tone="warn" title="Missing before launch">
          {gaps.join(" · ")}
        </Notice>
      )}
      <Card className="p-4 text-sm">
        <h2 className="mb-2 font-semibold">Integrations (secrets live in server environment variables, never here)</h2>
        <ul className="space-y-1">
          {integrations.map(([n, ok, note]) => (
            <li key={n}>
              <span className={ok ? "text-leaf-700" : "text-saffron-700"}>{ok ? "●" : "○"}</span> <b>{n}</b> — {note}
            </li>
          ))}
        </ul>
      </Card>
      <ActionForm draft="pause" action={pauseShopA} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
        <h2 className="font-semibold">Take a break</h2>
        <p className="text-sm text-ink-500">For holidays or stock-taking. Customers can still browse, track orders and pay, but can’t place new orders.</p>
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" name="paused" defaultChecked={s.paused} className="size-5 accent-burgundy-600" /> Pause new orders
        </label>
        <Field label="Message on every page" hint="Leave empty for our standard message.">
          <Input name="pauseMessage" defaultValue={s.pauseMessage} maxLength={200} placeholder={pauseNotice({ paused: true })!} />
        </Field>
        <Button variant="secondary">Save</Button>
      </ActionForm>
      <ActionForm draft="settings" action={saveSettingsA} className="space-y-4" confirm={{ title: "Save business settings?", body: "Changes apply to the live shop straight away.", yes: "Save settings" }}>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">Identity</h2>
          <Field label="Business name">
            <Input name="businessName" defaultValue={s.businessName} required />
          </Field>
          <Field label="Registered legal name">
            <Input name="legalName" defaultValue={s.legalName} placeholder="As on registration documents" />
          </Field>
          <Field label="Tagline" className="sm:col-span-2">
            <Input name="tagline" defaultValue={s.tagline} />
          </Field>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-sm font-medium text-ink-700">Logo</span>
            <ImagePicker key={s.logoUrl} name="logo" current={s.logoUrl} label="Use a different logo" hint="Leave empty to keep the Varad logo. PNG with transparent background works best · JPEG, PNG or WebP · up to 4 MB" />
          </div>
          {s.logoUrl && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="removeLogo" /> Remove this logo (go back to the Varad logo)
            </label>
          )}
          <Field label="FSSAI registration / licence no. (shop)">
            <Input name="fssaiLicence" defaultValue={s.fssaiLicence} />
          </Field>
          <Field label="GSTIN (leave blank if not registered)">
            <Input name="gstin" defaultValue={s.gstin} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">Address & contact</h2>
          <Field label="Address line 1">
            <Input name="line1" defaultValue={s.address.line1} required />
          </Field>
          <Field label="Address line 2">
            <Input name="line2" defaultValue={s.address.line2} />
          </Field>
          <Field label="City">
            <Input name="city" defaultValue={s.address.city} required />
          </Field>
          <Field label="State">
            <Input name="state" defaultValue={s.address.state} required />
          </Field>
          <Field label="Pincode">
            <Input name="pincode" defaultValue={s.address.pincode} required />
          </Field>
          <Field label="Phone (shown to customers)">
            <Input name="phone" defaultValue={s.phone} required />
          </Field>
          <Field label="WhatsApp number (with country code, digits)">
            <Input name="whatsapp" defaultValue={s.whatsapp} required />
          </Field>
          <Field label="Support email">
            <Input name="email" type="email" defaultValue={s.email} />
          </Field>
          <Field label="Opening / support hours">
            <Input name="openingHours" defaultValue={s.openingHours} placeholder="e.g. 9 am – 9 pm, all days" />
          </Field>
          <Field label="Instagram URL">
            <Input name="instagram" defaultValue={s.instagram} />
          </Field>
          <Field label="WhatsApp catalog URL">
            <Input name="whatsappCatalog" defaultValue={s.whatsappCatalog} />
          </Field>
          <Field label="Google Maps URL">
            <Input name="mapsUrl" defaultValue={s.mapsUrl} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">Grievance officer (shown on policy pages)</h2>
          <Field label="Name">
            <Input name="grievanceName" defaultValue={s.grievance.name} />
          </Field>
          <Field label="Designation">
            <Input name="grievanceDesignation" defaultValue={s.grievance.designation} />
          </Field>
          <Field label="Phone">
            <Input name="grievancePhone" defaultValue={s.grievance.phone} />
          </Field>
          <Field label="Email">
            <Input name="grievanceEmail" type="email" defaultValue={s.grievance.email} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">UPI payee (shown to customers on the payment screen)</h2>
          <Field label="UPI ID (VPA)" hint="Use a business UPI ID (Google Pay for Business, PhonePe Business, Paytm for Business). UPI apps often refuse website payments to a personal one.">
            <Input name="upiVpa" defaultValue={s.upi.vpa} placeholder="name@bank" />
          </Field>
          <Field label="Payee name (as shown in UPI apps)">
            <Input name="upiPayee" defaultValue={s.upi.payeeName} />
          </Field>
          <Field label="How long you take to check a payment" className="sm:col-span-2" hint="Customers read this after paying: “Checking usually takes …”. If you need days, raise “Hold while verifying UPI” below too, or the items may be sold to someone else.">
            <Input name="upiCheckTime" maxLength={60} defaultValue={s.upi.checkTime} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
          <h2 className="font-semibold sm:col-span-3">Delivery, payment windows & stock holds</h2>
          <Field label="Delivery fee ₹">
            <Input name="deliveryFee" defaultValue={rs(s.delivery.feePaise)} />
          </Field>
          <Field label="Free delivery from ₹ (after discounts)">
            <Input name="freeAbove" defaultValue={rs(s.delivery.freeAbovePaise)} />
          </Field>
          <Field label="Delivery promise (hours after confirmation)">
            <Input name="windowHours" type="number" defaultValue={s.delivery.windowHours} />
          </Field>
          <Field label="UPI payment window (minutes)" hint="Stock is held this long for unpaid UPI orders.">
            <Input name="upiPaymentMinutes" type="number" min={10} defaultValue={s.delivery.upiPaymentMinutes} />
          </Field>
          <Field label="Hold while verifying UPI (hours)">
            <Input name="verificationHoldHours" type="number" min={1} defaultValue={s.delivery.verificationHoldHours} />
          </Field>
          <Field label="Hold for COD acceptance (hours)">
            <Input name="codAcceptHours" type="number" min={1} defaultValue={s.delivery.codAcceptHours} />
          </Field>
          <Field label="Report issues within (hours of delivery)" hint="Used in policies and bills. Leave blank until decided.">
            <Input name="issueReportHours" type="number" defaultValue={s.policy.issueReportHours} />
          </Field>
          <Field label="Refund processing (days)" hint="Leave blank until decided.">
            <Input name="refundProcessingDays" type="number" defaultValue={s.policy.refundProcessingDays} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
          <h2 className="font-semibold sm:col-span-3">Service area</h2>
          <Field label="Area label" className="sm:col-span-3">
            <Input name="areasLabel" defaultValue={s.service.areasLabel} />
          </Field>
          <Field label="Serviceable pincodes" hint="Starter list for Pune + PCMC — verify against real routes." className="sm:col-span-3">
            <Textarea name="pincodes" defaultValue={s.service.pincodes.join(", ")} rows={4} className="font-mono md:text-xs" />
          </Field>
          <Field label="Centre latitude">
            <Input name="centerLat" defaultValue={s.service.center.lat} />
          </Field>
          <Field label="Centre longitude">
            <Input name="centerLng" defaultValue={s.service.center.lng} />
          </Field>
          <Field label="Radius (km) for pinned locations">
            <Input name="radiusKm" defaultValue={s.service.radiusKm} />
          </Field>
        </Card>
        <Card className="grid grid-cols-1 gap-3 p-4">
          <h2 className="font-semibold">Default search listing</h2>
          <Field label="Site title">
            <Input name="seoTitle" defaultValue={s.seo.title} maxLength={70} />
          </Field>
          <Field label="Site description">
            <Input name="seoDescription" defaultValue={s.seo.description} maxLength={170} />
          </Field>
        </Card>
        <Button size="lg">Save settings</Button>
      </ActionForm>
    </div>
  );
}
