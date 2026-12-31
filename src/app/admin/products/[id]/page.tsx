import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { deleteProductA, deleteVariantA, editProductImages, saveProductA, saveVariantA, uploadProductImage } from "@/app/actions/admin";
import { ActionButton, ActionForm, UploadForm } from "@/components/admin-ui";
import { AddPanel, MoreOptions } from "@/components/admin-list";
import { ChipSelect } from "@/components/chip-select";
import { ImagePicker } from "@/components/image-picker";
import { ProductVideos } from "@/components/product-videos";
import { Badge, Button, ButtonLink, Card, Choice, Field, Icon, Input, Notice, Textarea } from "@/components/ui";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { shelfNames, shelfOf } from "@/lib/subcategories";
import { requireAdmin } from "@/lib/session";
import type { CategoryDoc, ProductDoc, VariantDoc } from "@/lib/types";
import { everOrdered, MAX_VIDEOS } from "@/server/catalog-admin";
import { MAX_VIDEO_BYTES, VIDEOS_ON } from "@/server/storage";

export const metadata = { title: "Edit product" };

const rs = (p?: number) => (p != null ? (p / 100).toFixed(2) : "");

/** A numbered heading so a long page reads as a short list of jobs. */
const Part = ({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28 space-y-3">
    <div>
      <h2 id={`${id}-h`} className="font-display text-xl font-bold text-ink-900">
        {title}
      </h2>
      {hint && <p className="text-sm text-ink-500">{hint}</p>}
    </div>
    {children}
  </section>
);

function VariantForm({ productId, v, count }: { productId: string; v?: VariantDoc; count: number }) {
  return (
    <ActionForm draft={`pack:${v?._id ?? `new-${productId}`}`} action={saveVariantA} resetOnSuccess={!v} className="space-y-4">
      <input type="hidden" name="productId" value={productId} />
      {v && <input type="hidden" name="id" value={String(v._id)} />}
      <Field label="Pack size *" hint="The number printed on the pack, e.g. 250">
        <Input name="netQty" defaultValue={v?.netQty} inputMode="decimal" required autoComplete="off" />
      </Field>
      <Choice label="Unit" name="netUnit" defaultValue={v?.netUnit ?? "g"} options={[["g", "g"], ["kg", "kg"], ["ml", "ml"], ["l", "litre"], ["pc", "pieces"]]} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="MRP ₹ *" hint="As printed on the pack">
          <Input name="mrp" defaultValue={rs(v?.mrpPaise)} inputMode="decimal" required autoComplete="off" />
        </Field>
        <Field label="Selling price ₹ *" hint="Never above the MRP">
          <Input name="price" defaultValue={rs(v?.pricePaise)} inputMode="decimal" required autoComplete="off" />
        </Field>
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" name="active" defaultChecked={v ? v.active : true} className="size-5 accent-leaf-600" /> Sell this pack
      </label>
      <MoreOptions>
        <Field label="Pack name" hint="Empty = made from size and unit, like “250 g”">
          <Input name="label" defaultValue={v?.label} />
        </Field>
        <Field label="Stock code (SKU)" hint="Empty = made for you">
          <Input name="sku" defaultValue={v?.sku} />
        </Field>
        <Field label="Warn me when stock is below">
          <Input name="lowStockThreshold" type="number" min={0} defaultValue={v?.lowStockThreshold ?? 5} />
        </Field>
        <Field label="Position">
          <Input name="sortOrder" type="number" defaultValue={v?.sortOrder ?? count} />
        </Field>
      </MoreOptions>
      <Button>{v ? "Save pack" : "Add pack size"}</Button>
    </ActionForm>
  );
}

export default async function EditProduct({ params, searchParams }: PageProps<"/admin/products/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const added = (await searchParams).added === "1";
  const p: ProductDoc | null = ObjectId.isValid(id) ? await C.products.findOne({ _id: new ObjectId(id) }) : null;
  if (!p) notFound();
  const [brands, cats, variants] = await Promise.all([
    C.brands.find({}).sort({ name: 1 }).toArray(),
    C.categories.find({}).sort({ sortOrder: 1 }).toArray(),
    C.variants.find({ productId: new ObjectId(id) }).sort({ sortOrder: 1 }).toArray(),
  ]);
  const packOrdered = await Promise.all(variants.map((v) => everOrdered([v._id])));
  const ordered = packOrdered.some(Boolean);
  const stock = variants.reduce((n, v) => n + v.available, 0);
  const f = p.food ?? {};
  const n = p.nonFood ?? {};
  const food: [keyof typeof f, string, boolean][] = [
    ["ingredients", "Ingredients (as on pack)", true],
    ["allergens", "Allergen declaration (“Contains: …”)", true],
    ["additives", "Additives", false],
    ["nutrition", "Nutrition information (per 100 g, as on pack)", true],
    ["storage", "Storage instructions", false],
    ["shelfLife", "Shelf life / best before (as on pack)", false],
    ["instructions", "Instructions for use", false],
    ["manufacturer", "Manufacturer / packer name & address", true],
    ["marketer", "Marketed by (brand owner) name & address", false],
    ["fssaiLicence", "Brand owner’s FSSAI licence no.", false],
    ["consumerCare", "Consumer care details", false],
    ["importer", "Importer (imported goods only)", false],
    ["countryOfOrigin", "Country of origin", false],
  ];
  const nonFood: [keyof typeof n, string][] = [
    ["material", "Material"],
    ["capacity", "Capacity"],
    ["dimensions", "Dimensions"],
    ["care", "Care instructions"],
    ["warranty", "Warranty"],
    ["manufacturer", "Manufacturer / packer"],
    ["consumerCare", "Consumer care"],
    ["importer", "Importer"],
    ["countryOfOrigin", "Country of origin"],
  ];
  const cat = cats.find((c) => c._id.equals(p.categoryId));
  const auto = shelfOf(cat?.slug ?? "", p.name).name;
  const named = await C.products.find({ $or: [{ subcategory: { $gt: "" } }, { "alsoIn.0": { $exists: true } }] }, { projection: { categoryId: 1, subcategory: 1, alsoIn: 1 } }).toArray();
  /** ours and those typed on any product */
  const shelvesIn = (c?: CategoryDoc) =>
    c ? [...new Set([...shelfNames(c.slug), ...named.flatMap((x) => [x, ...(x.alsoIn ?? [])]).flatMap((a) => (a.categoryId.equals(c._id) && a.subcategory ? [shelfOf(c.slug, "", a.subcategory).name] : []))])] : [];
  const shelves = shelvesIn(cat);
  const main = `${p.categoryId}:${shelfOf(cat?.slug ?? "", p.name, p.subcategory).name}`;
  const places = cats.map((c) => {
    const options = (shelvesIn(c).length ? shelvesIn(c) : [""]).map((name) => ({ value: `${c._id}:${name}`, label: name || `All ${c.name}` })).filter((o) => o.value !== main && o.value !== `${p.categoryId}:`);
    const chosen = (p.alsoIn ?? []).filter((a) => a.categoryId.equals(c._id)).map((a) => `${c._id}:${a.subcategory && shelfOf(c.slug, "", a.subcategory).name}`);
    return { c, options, chosen: options.filter((o) => chosen.includes(o.value)) };
  });
  const also = places.flatMap(({ c, chosen }) => chosen.map((o) => `${c.name} · ${o.label}`));
  const checks: [done: boolean, text: string, to: string][] = [
    [p.images.length > 0, "Photo added", "#photos"],
    [variants.some((v) => v.active), "Pack size and price set", "#price"],
    [variants.some((v) => v.available > 0), "Stock in hand", "#price"],
    [p.status === "active", "Switched to “On sale”", "#details"],
    [!cat || cat.visible, "Category is shown to customers", "/admin/categories"],
    [p.kind === "food" ? !!p.food?.ingredients : !!p.nonFood?.manufacturer, "Label details copied from the pack", "#label"],
  ];
  const todo = checks.filter(([done]) => !done);
  const thumb = p.images[0];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/admin/products" className="text-sm font-semibold text-burgundy-700">
        ← Products
      </Link>
      <header className="flex items-center gap-4">
        <span className="relative size-20 shrink-0 overflow-hidden rounded-2xl bg-[var(--color-tile)]">
          {thumb ? <Image src={thumb} alt="" fill sizes="80px" className="object-contain p-1.5 mix-blend-multiply" /> : <Icon name="cart" className="m-6 size-8 text-ink-300" />}
        </span>
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink-900">{p.name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <Badge tone={p.status === "active" ? "good" : p.status === "draft" ? "neutral" : "bad"}>{p.status === "active" ? "On sale" : p.status === "draft" ? "Draft" : "Discontinued"}</Badge>
            {/* no new window for the shop's own pages: the installed app would show it with a browser bar on top */}
            <Link href={`/p/${p.slug}`} className="font-semibold text-burgundy-700 underline">
              See it in the shop
            </Link>
          </p>
        </div>
      </header>
      {added && (
        <Notice tone="good" title="Product added">
          Check the details below.{" "}
          <Link href="/admin/products/new" className="font-semibold underline">
            Add another product
          </Link>
        </Notice>
      )}
      <Card className="space-y-2 p-4">
        <h2 className="font-semibold">{todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} left before it sells well` : "All set — this product is ready to sell"}</h2>
        <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {checks.map(([done, text, to]) => (
            <li key={text}>
              <a href={to} className={`flex min-h-9 items-center gap-2 text-sm ${done ? "text-ink-500" : "font-semibold text-saffron-700"}`}>
                <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full ${done ? "bg-leaf-600 text-white" : "border-2 border-saffron-400"}`}>
                  {done && <Icon name="check" className="size-3.5" />}
                </span>
                {text}
                {!done && <span className="sr-only"> (to do)</span>}
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Part id="price" title="Price and stock" hint="Each size you sell is a pack. Selling price can never be higher than the MRP on the pack.">
        <div className="space-y-2">
          {variants.map((v, i) => (
            <Card key={String(v._id)} className="p-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {v.label} <span className="tabular-nums">{rupees(v.pricePaise)}</span>
                    {v.mrpPaise > v.pricePaise && <span className="text-sm font-normal text-ink-500 line-through">{rupees(v.mrpPaise)}</span>}
                    {!v.active && <Badge>Not on sale</Badge>}
                  </p>
                  <p className={`text-sm ${v.available <= v.lowStockThreshold ? "font-semibold text-saffron-700" : "text-ink-500"}`}>
                    {v.available} in stock{v.reserved > 0 && ` · ${v.reserved} held for orders`}
                  </p>
                </div>
                <ButtonLink href={`/admin/inventory/${v._id}`} size="sm">
                  Add stock
                </ButtonLink>
              </div>
              <details className="mt-3 border-t border-cream-200 pt-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-burgundy-700 [&::-webkit-details-marker]:hidden">Change price or details</summary>
                <div className="pt-2">
                  <VariantForm productId={id} v={v} count={variants.length} />
                </div>
              </details>
              {variants.length > 1 &&
                (packOrdered[i] ? (
                  <p className="text-sm text-ink-500">Customers have ordered this pack, so it can’t be deleted. To stop selling it, untick “Sell this pack”.</p>
                ) : (
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    className="-ml-3 !text-danger-600"
                    action={deleteVariantA.bind(null, String(v._id))}
                    confirm={{ title: `Delete the ${v.label} pack?`, body: `${v.available ? `The ${v.available} in stock go too. ` : ""}This can’t be undone.`, yes: "Delete pack", no: "Keep it", danger: true }}
                  >
                    <Icon name="trash" /> Delete this pack
                  </ActionButton>
                ))}
            </Card>
          ))}
        </div>
        <AddPanel label={variants.length ? "Add another pack size" : "Add a pack size and price"} open={!variants.length}>
          <VariantForm productId={id} count={variants.length} />
        </AddPanel>
      </Part>

      <Part id="photos" title={VIDEOS_ON ? "Photos and videos" : "Photos"} hint="The first product photo is the main picture in the shop.">
        {(["images", "labelImages"] as const).map((field) => (
          <Card key={field} className="space-y-3 p-4">
            <h3 className="font-semibold">{field === "images" ? "Product photos" : "Label / back-of-pack photos"}</h3>
            {(p[field] ?? []).length > 0 && (
              <ul className="flex flex-wrap gap-3">
                {(p[field] ?? []).map((url, i) => (
                  <li key={url} className="w-28 space-y-1 text-center">
                    <span className="relative block size-28 overflow-hidden rounded-xl border border-cream-300 bg-white">
                      <Image src={url} alt="" fill sizes="112px" className="object-contain" />
                    </span>
                    {i > 0 && (
                      <ActionButton size="sm" variant="ghost" action={editProductImages.bind(null, id, field, url, "first")}>
                        Make main
                      </ActionButton>
                    )}
                    <ActionButton size="sm" variant="ghost" action={editProductImages.bind(null, id, field, url, "remove")} confirm={{ title: "Remove this image?", yes: "Remove", danger: true }}>
                      Remove
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
            <UploadForm action={uploadProductImage.bind(null, id, field)} className="space-y-2">
              <ImagePicker name="files" multiple required label={field === "images" ? "Add product photos" : "Add label photos"} hint="Pick several at once · JPEG, PNG or WebP · big phone photos are made smaller for you" />
              <Button size="sm">Upload</Button>
            </UploadForm>
          </Card>
        ))}
        {VIDEOS_ON && (
          <Card className="space-y-3 p-4">
            <h3 className="font-semibold">Videos</h3>
            <ProductVideos productId={id} videos={p.videos ?? []} hasPhoto={p.images.length > 0} max={MAX_VIDEOS} maxMb={MAX_VIDEO_BYTES / 1024 / 1024} />
          </Card>
        )}
      </Part>

      <Part id="details" title="Details" hint="Name, shelf and whether it is on sale.">
        <ActionForm draft={`product:${id}`} action={saveProductA} className="space-y-4">
          <input type="hidden" name="id" value={id} />
          <Card className="space-y-4 p-4">
            <Field label="Product name *">
              <Input name="name" defaultValue={p.name} required autoComplete="off" />
            </Field>
            <Choice label="Brand *" name="brandId" required defaultValue={String(p.brandId)} options={brands.map((b) => [String(b._id), b.name] as const)} />
            <Choice label="Main category *" name="categoryId" required defaultValue={String(p.categoryId)} options={cats.map((c) => [String(c._id), c.visible ? c.name : `${c.name} (hidden)`] as const)} />
            <Field label="Subcategory" hint={`Where it sits inside the main category. Empty: the shop goes by the name (${auto}).`}>
              <Input name="subcategory" list="shelves" defaultValue={p.subcategory} maxLength={30} placeholder={auto} autoComplete="off" />
              <datalist id="shelves">
                {shelves.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </Field>
            <MoreOptions label={also.length ? `Also shown in ${also.join(", ")}` : "Also show it in other categories"}>
              <p className="text-sm text-ink-500 sm:col-span-2">Tap every other place where customers should find it. A coupon for one of these categories counts for it too.</p>
              {places.map(({ c, options, chosen }) => options.length > 0 && <ChipSelect key={String(c._id)} name="alsoIn" label={c.visible ? c.name : `${c.name} (hidden)`} emptyMeans="" options={options} defaultValue={chosen.map((o) => o.value)} />)}
            </MoreOptions>
            <Choice label="Is it for sale?" name="status" defaultValue={p.status} options={[["draft", "Draft (hidden)"], ["active", "On sale"], ["discontinued", "Discontinued"]]} hint="Discontinued keeps the page but stops sales." />
            <Field label="Description">
              <Textarea name="description" defaultValue={p.description} rows={3} />
            </Field>
            <div id="label" className="scroll-mt-28">
              <MoreOptions label={p.kind === "food" ? "Label information (copy exactly from the pack)" : "Product details"}>
                {p.kind === "food"
                  ? [
                      <Choice key="dietary" label="Veg / non-veg (as declared on pack)" name="food.dietary" defaultValue={f.dietary ?? ""} options={[["", "Not entered"], ["veg", "Veg (green mark)"], ["nonveg", "Non-veg (brown mark)"]]} className="sm:col-span-2" />,
                      ...food.map(([k, label, long]) => (
                        <Field key={k} label={label} className={long ? "sm:col-span-2" : ""}>
                          {long ? <Textarea name={`food.${k}`} defaultValue={f[k]} rows={2} /> : <Input name={`food.${k}`} defaultValue={f[k]} />}
                        </Field>
                      )),
                    ]
                  : nonFood.map(([k, label]) => (
                      <Field key={k} label={label}>
                        <Input name={`nonFood.${k}`} defaultValue={n[k]} />
                      </Field>
                    ))}
              </MoreOptions>
            </div>
            <Notice tone="info">Copy label information exactly from the pack. Never add health claims or dietary labels that aren’t printed on the pack.</Notice>
            <MoreOptions label="More options (search words, web address, home page spots)">
              <Choice label="Type" name="kind" defaultValue={p.kind} options={[["food", "Food"], ["nonfood", "Not food"]]} className="sm:col-span-2" />
              <Field label="Search words" hint="Comma separated, e.g. indori-classics, upvas">
                <Input name="tags" defaultValue={p.tags?.join(", ")} />
              </Field>
              <Field label="Web address" hint="Empty = made from the name. Changing it redirects the old one.">
                <Input name="slug" defaultValue={p.slug} />
              </Field>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="bestseller" defaultChecked={p.bestseller} className="size-5 accent-burgundy-600" /> Show in Bestsellers
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="featured" defaultChecked={p.featured} className="size-5 accent-burgundy-600" /> Show in Handpicked
              </label>
              <Field label="Other facts (one per line, “Label: value”)" className="sm:col-span-2">
                <Textarea name="attributes" defaultValue={p.attributes?.map((a) => `${a.label}: ${a.value}`).join("\n")} rows={3} />
              </Field>
              <Field label="Google title" hint="Empty = brand, name and pack size">
                <Input name="seoTitle" defaultValue={p.seo?.title} maxLength={70} />
              </Field>
              <Field label="Google description">
                <Input name="seoDescription" defaultValue={p.seo?.description} maxLength={160} />
              </Field>
            </MoreOptions>
          </Card>
          <Button size="lg">Save changes</Button>
        </ActionForm>
      </Part>

      <Part
        id="delete"
        title="Delete this product"
        hint={ordered ? "Customers have ordered it, so it stays on record. To stop selling it, choose Discontinued or Draft under “Is it for sale?” above." : "For a product added by mistake. Possible only while nobody has ordered it."}
      >
        {!ordered && (
          <ActionButton
            variant="danger"
            action={deleteProductA.bind(null, id)}
            confirm={{ title: `Delete “${p.name}”?`, body: `Its pack sizes, photos${stock ? ` and the ${stock} in stock` : ""} go too. This can’t be undone.`, yes: "Delete product", no: "Keep it", danger: true }}
          >
            <Icon name="trash" /> Delete product
          </ActionButton>
        )}
      </Part>
    </div>
  );
}
