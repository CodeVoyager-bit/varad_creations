import { saveBrandA } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin-ui";
import { AddPanel, ItemRow, MoreOptions } from "@/components/admin-list";
import { ImagePicker } from "@/components/image-picker";
import { Button, Field, Input } from "@/components/ui";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import type { BrandDoc } from "@/lib/types";

export const metadata = { title: "Brands" };

function BrandForm({ b, position }: { b?: BrandDoc; position: number }) {
  return (
    <ActionForm draft={`brand:${b?._id ?? "new"}`} action={saveBrandA} resetOnSuccess={!b} className="space-y-4">
      {b && <input type="hidden" name="id" value={String(b._id)} />}
      <Field label="Brand name *">
        <Input name="name" defaultValue={b?.name} required placeholder="e.g. Agrawal 420" autoComplete="off" />
      </Field>
      <div>
        <span className="mb-1 block text-sm font-medium text-ink-700">Logo (optional)</span>
        <ImagePicker key={b?.logo} name="logo" current={b?.logo} label="Upload logo" />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" name="visible" defaultChecked={b ? b.visible : true} className="size-5 accent-leaf-600" /> Show to customers
      </label>
      <MoreOptions>
        <Field label="Short description" className="sm:col-span-2">
          <Input name="description" defaultValue={b?.description} />
        </Field>
        <Field label="Position in list" hint="Smaller numbers come first">
          <Input name="sortOrder" type="number" defaultValue={b?.sortOrder ?? position} />
        </Field>
        <Field label="Web address" hint="Leave empty to make one from the name">
          <Input name="slug" defaultValue={b?.slug} />
        </Field>
        <Field label="Google title">
          <Input name="seoTitle" defaultValue={b?.seo?.title} />
        </Field>
        <Field label="Google description">
          <Input name="seoDescription" defaultValue={b?.seo?.description} />
        </Field>
      </MoreOptions>
      <Button>{b ? "Save changes" : "Add brand"}</Button>
    </ActionForm>
  );
}

export default async function Brands({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const adding = (await searchParams).add === "1";
  const [brands, counts] = await Promise.all([
    C.brands.find({}).sort({ sortOrder: 1, name: 1 }).toArray(),
    C.products.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: "$brandId", n: { $sum: 1 } } }]).toArray(),
  ]);
  const count = (id: unknown) => counts.find((x) => String(x._id) === String(id))?.n ?? 0;
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Brands</h1>
        <p className="text-sm text-ink-500">The makers of what you sell. Hiding a brand also hides its products.</p>
      </div>
      <AddPanel label="Add brand" open={adding}>
        <BrandForm position={brands.length} />
      </AddPanel>
      {brands.map((b) => (
        <ItemRow key={String(b._id)} group="brand" image={b.logo} title={b.name} summary={`${count(b._id)} product${count(b._id) === 1 ? "" : "s"}`} hidden={!b.visible}>
          <BrandForm b={b} position={brands.length} />
        </ItemRow>
      ))}
    </div>
  );
}
