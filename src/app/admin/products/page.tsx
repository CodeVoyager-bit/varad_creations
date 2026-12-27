import Image from "next/image";
import Link from "next/link";
import { ObjectId } from "mongodb";
import { listSize, More } from "@/components/admin-list";
import { LiveSearch } from "@/components/live-search";
import { Badge, ButtonLink, cx, EmptyState, Icon, inputClass } from "@/components/ui";
import { C } from "@/lib/db";
import { rupees } from "@/lib/money";
import { requireAdmin } from "@/lib/session";
import { searchKey, searchWords } from "@/lib/typed";

export const metadata = { title: "Products" };

const PAGE = 50;
const FILTERS = [
  ["all", "All"],
  ["sale", "On sale"],
  ["draft", "Draft"],
  ["attention", "Needs attention"],
] as const;

export default async function Products({ searchParams }: PageProps<"/admin/products">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 60);
  const show = FILTERS.find(([k]) => k === sp.show)?.[0] ?? "all";
  const cat = ObjectId.isValid(String(sp.cat)) ? String(sp.cat) : "";
  // ponytail: every product in the category is read, because the counts on the tabs need stock and photos; page it in the database past a few thousand products
  const [all, brands, cats] = await Promise.all([
    C.products.find(cat ? { $or: [{ categoryId: new ObjectId(cat) }, { "alsoIn.categoryId": new ObjectId(cat) }] } : {}, { projection: { name: 1, images: 1, status: 1, categoryId: 1, alsoIn: 1, brandId: 1, tags: 1 } }).sort({ updatedAt: -1 }).toArray(),
    C.brands.find({}).toArray(),
    C.categories.find({}).sort({ sortOrder: 1, name: 1 }).toArray(),
  ]);
  // by the names brands and categories have today, the same way customers search
  const nameOf = (list: { _id: ObjectId; name: string }[], id: ObjectId) => list.find((x) => x._id.equals(id))?.name ?? "";
  const words = searchWords(q);
  const found = all.filter((p) => {
    const text = searchKey(`${p.name} ${nameOf(brands, p.brandId)} ${[p, ...(p.alsoIn ?? [])].map((a) => nameOf(cats, a.categoryId)).join(" ")} ${p.tags.join(" ")}`);
    return words.every((w) => text.includes(w));
  });
  const variants = await C.variants.find({ productId: { $in: found.map((p) => p._id) } }).toArray();
  // what stops a product selling well, in plain words
  const rows = found.map((p) => {
    const vs = variants.filter((v) => v.productId.equals(p._id));
    const problems = [!p.images.length && "No photo", !vs.length && "No pack size or price", vs.length > 0 && vs.every((v) => v.available <= 0) && "Out of stock", vs.some((v) => v.available > 0 && v.available <= v.lowStockThreshold) && "Running low"].filter(Boolean) as string[];
    return { p, vs, problems, cat: cats.find((c) => c._id.equals(p.categoryId)), brand: brands.find((b) => b._id.equals(p.brandId)) };
  });
  type Row = (typeof rows)[number];
  const tests: Record<(typeof FILTERS)[number][0], (r: Row) => boolean> = {
    all: () => true,
    sale: (r) => r.p.status === "active",
    draft: (r) => r.p.status === "draft",
    attention: (r) => r.problems.length > 0,
  };
  const matches = rows.filter(tests[show]);
  const list = matches.slice(0, listSize(sp, PAGE));
  const n = (k: (typeof FILTERS)[number][0]) => rows.filter(tests[k]).length;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink-900">Products</h1>
        <ButtonLink href="/admin/products/new">
          <Icon name="plus" className="size-4" /> Add product
        </ButtonLink>
      </div>
      <LiveSearch placeholder="Name, brand or category" label="Search products" keep={{ show }}>
        <select key={cat} name="cat" defaultValue={cat} aria-label="Category" className={cx(inputClass, "!w-auto max-w-full pr-8")}>
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={String(c._id)} value={String(c._id)}>
              {c.name}
              {c.visible ? "" : " (hidden)"}
            </option>
          ))}
        </select>
      </LiveSearch>
      <nav aria-label="Filter products" className="scrollbar-none flex gap-1.5 overflow-x-auto">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/products?show=${k}${cat ? `&cat=${cat}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={k === show ? "page" : undefined} className={cx("shrink-0 rounded-full px-3.5 py-2.5 text-sm font-semibold md:py-1.5", k === show ? "bg-ink-900 text-white" : "bg-white text-ink-700 ring-1 ring-black/5")}>
            {label} <span className="opacity-60">{n(k)}</span>
          </Link>
        ))}
      </nav>
      {list.length ? (
        <ul className="divide-y divide-cream-100 overflow-hidden rounded-3xl bg-white ring-1 ring-black/5">
          {list.map(({ p, vs, problems, cat, brand }) => (
            <li key={String(p._id)}>
              <Link href={`/admin/products/${p._id}`} className="flex items-center gap-3 p-3 hover:bg-cream-50">
                <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-[var(--color-tile)]">
                  {p.images[0] ? <Image src={p.images[0]} alt="" fill sizes="56px" className="object-contain p-1 mix-blend-multiply" /> : <Icon name="cart" className="m-4 size-6 text-ink-300" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <b className="min-w-0 text-ink-900">{p.name}</b>
                    <Badge tone={p.status === "active" ? "good" : p.status === "draft" ? "neutral" : "bad"}>{p.status === "active" ? "On sale" : p.status === "draft" ? "Draft" : "Discontinued"}</Badge>
                  </span>
                  <span className="block truncate text-sm text-ink-500">
                    {brand?.name} · {cat?.name}
                    {cat && !cat.visible && " (hidden)"}
                  </span>
                  {vs.map((v) => (
                    <span key={String(v._id)} className="block text-sm text-ink-700">
                      {v.label} · {rupees(v.pricePaise)} · {v.available} in stock
                    </span>
                  ))}
                  {problems.length > 0 && <span className="mt-0.5 block text-xs font-semibold text-saffron-700">{problems.join(" · ")}</span>}
                </span>
                <Icon name="chevron" className="size-5 shrink-0 text-ink-300" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No products here" body={q ? "Try a different word." : "Add your first product to see it here."} action={<ButtonLink href="/admin/products/new">Add product</ButtonLink>} />
      )}
      <More shown={list.length} total={matches.length} query={sp} page={PAGE} />
    </div>
  );
}
