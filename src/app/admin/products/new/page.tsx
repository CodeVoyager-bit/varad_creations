import Link from "next/link";
import { quickAddProductA } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin-ui";
import { ImagePicker } from "@/components/image-picker";
import { Button, Card, Choice, Field, Input } from "@/components/ui";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Add a product" };

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <fieldset className="space-y-4">
        <legend className="float-left mb-4 flex w-full items-center gap-2 font-semibold text-ink-900">
          <span aria-hidden className="grid size-7 place-items-center rounded-full bg-ink-900 text-sm text-white">
            {n}
          </span>
          {title}
        </legend>
        <div className="clear-both space-y-4">{children}</div>
      </fieldset>
    </Card>
  );
}

/** One screen for the whole job: what it is, what it costs, how many you have. */
export default async function NewProduct() {
  await requireAdmin();
  const [brands, cats] = await Promise.all([C.brands.find({}).sort({ name: 1 }).toArray(), C.categories.find({}).sort({ sortOrder: 1 }).toArray()]);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/admin/products" className="text-sm font-semibold text-burgundy-700">
        ← Products
      </Link>
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Add a product</h1>
        <p className="text-sm text-ink-500">Copy what is printed on the pack. Ingredients and other label details can be added afterwards.</p>
      </div>
      <ActionForm draft="product:new" action={quickAddProductA} className="space-y-4">
        <Step n={1} title="What is it?">
          <ImagePicker name="photo" label="Add a photo" hint="Front of the pack · up to 4 MB" />
          <Field label="Product name *">
            <Input name="name" required maxLength={120} placeholder="e.g. Ratlami Sev" autoComplete="off" />
          </Field>
          <div className="space-y-2">
            <Choice label="Brand *" name="brandId" defaultValue="" options={brands.map((b) => [String(b._id), b.name] as const)} />
            <Input name="newBrand" aria-label="New brand name" placeholder="Not listed? Type the new brand here" maxLength={60} autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Choice label="Category *" name="categoryId" defaultValue="" options={cats.map((c) => [String(c._id), c.visible ? c.name : `${c.name} (hidden)`] as const)} />
            <Input name="newCategory" aria-label="New category name" placeholder="Not listed? Type the new category here" maxLength={60} autoComplete="off" />
          </div>
        </Step>
        <Step n={2} title="Pack size and price">
          <Field label="Pack size *">
            <Input name="netQty" required inputMode="decimal" placeholder="e.g. 250" autoComplete="off" />
          </Field>
          <Choice label="Unit" name="netUnit" options={[["g", "g"], ["kg", "kg"], ["ml", "ml"], ["l", "litre"], ["pc", "pieces"]]} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="MRP ₹ *" hint="As printed on the pack">
              <Input name="mrp" required inputMode="decimal" autoComplete="off" />
            </Field>
            <Field label="Selling price ₹" hint="Empty = same as MRP">
              <Input name="price" inputMode="decimal" autoComplete="off" />
            </Field>
          </div>
        </Step>
        <Step n={3} title="Stock you have now (optional)">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Number of packs">
              <Input name="qty" type="number" min={0} step={1} inputMode="numeric" />
            </Field>
            <Field label="Batch no.">
              <Input name="batchNo" maxLength={40} autoComplete="off" />
            </Field>
          </div>
          <Field label="Expiry / best before" hint="Needed for food if you enter packs">
            <Input name="expiryDate" type="date" />
          </Field>
        </Step>
        <Card className="space-y-3 p-4">
          <label className="flex min-h-11 items-center gap-3 font-medium">
            <input type="checkbox" name="publish" defaultChecked className="size-5 accent-leaf-600" /> Show it in the shop now
          </label>
          <Button size="lg" block>
            Add product
          </Button>
        </Card>
      </ActionForm>
    </div>
  );
}
