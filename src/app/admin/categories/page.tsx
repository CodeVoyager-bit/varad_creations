import { saveCategoryA } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin-ui";
import { AddPanel, ItemRow, MoreOptions } from "@/components/admin-list";
import { ImagePicker } from "@/components/image-picker";
import { Button, Choice, Field, Input } from "@/components/ui";
import { C } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import type { CategoryDoc } from "@/lib/types";

export const metadata = { title: "Categories" };

function CategoryForm({ c, position }: { c?: CategoryDoc; position: number }) {
  return (
    <ActionForm draft={`category:${c?._id ?? "new"}`} action={saveCategoryA} resetOnSuccess={!c} className="space-y-4">
      {c && <input type="hidden" name="id" value={String(c._id)} />}
      <Field label="Category name *">
        <Input name="name" defaultValue={c?.name} required placeholder="e.g. Namkeen" autoComplete="off" />
      </Field>
      <div>
        <span className="mb-1 block text-sm font-medium text-ink-700">Picture (optional)</span>
        <ImagePicker key={c?.image} name="image" current={c?.image} label="Upload picture" />
      </div>
      <Choice label="What's in it?" name="kind" defaultValue={c?.kind ?? "food"} options={[["food", "Food"], ["nonfood", "Not food"]]} />
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" name="visible" defaultChecked={c ? c.visible : true} className="size-5 accent-leaf-600" /> Show to customers
      </label>
      <MoreOptions>
        <Field label="Short description" className="sm:col-span-2">
          <Input name="description" defaultValue={c?.description} />
        </Field>
        <Field label="Position in list" hint="Smaller numbers come first">
          <Input name="sortOrder" type="number" defaultValue={c?.sortOrder ?? position} />
        </Field>
        <Field label="Web address" hint="Leave empty to make one from the name">
          <Input name="slug" defaultValue={c?.slug} />
        </Field>
        <Field label="Google title">
          <Input name="seoTitle" defaultValue={c?.seo?.title} />
        </Field>
        <Field label="Google description">
          <Input name="seoDescription" defaultValue={c?.seo?.description} />
        </Field>
      </MoreOptions>
      <Button>{c ? "Save changes" : "Add category"}</Button>
    </ActionForm>
  );
}

export default async function Categories({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const adding = (await searchParams).add === "1";
  const [cats, counts] = await Promise.all([
    C.categories.find({}).sort({ sortOrder: 1, name: 1 }).toArray(),
    C.products.aggregate<{ _id: unknown; n: number }>([{ $project: { c: { $setUnion: [["$categoryId"], { $ifNull: ["$alsoIn.categoryId", []] }] } } }, { $unwind: "$c" }, { $group: { _id: "$c", n: { $sum: 1 } } }]).toArray(),
  ]);
  const count = (id: unknown) => counts.find((x) => String(x._id) === String(id))?.n ?? 0;
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Categories</h1>
        <p className="text-sm text-ink-500">The shelves customers browse. Hiding a category also hides every product that has it as main category.</p>
      </div>
      <AddPanel label="Add category" open={adding}>
        <CategoryForm position={cats.length} />
      </AddPanel>
      {cats.map((c) => (
        <ItemRow key={String(c._id)} group="category" image={c.image} title={c.name} summary={`${count(c._id)} product${count(c._id) === 1 ? "" : "s"}`} hidden={!c.visible}>
          <CategoryForm c={c} position={cats.length} />
        </ItemRow>
      ))}
    </div>
  );
}
