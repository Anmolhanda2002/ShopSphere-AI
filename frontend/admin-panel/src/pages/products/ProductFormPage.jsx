import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Plus, Trash2, Wand2 } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { patch, post } from '../../services/api';
import ImageUploader from '../../components/ImageUploader';
import { Card, ErrorState, Field, PageHeader, Spinner, TableSkeleton, Toggle } from '../../components/ui';
import { assetUrl, compact, toDateTimeInput, toPaise, toRupees } from '../../utils/format';
import { flattenTree } from '../../utils/tree';
import { useAuthStore } from '../../store/authStore';

const variantSchema = z.object({
  _id: z.string().optional(),
  sku: z.string().trim().min(3, 'SKU required').regex(/^[A-Za-z0-9-]+$/, 'A-Z, 0-9 and - only'),
  size: z.string().max(10).optional(),
  color: z.string().max(40).optional(),
  colorHex: z.string().regex(/^(#[0-9a-fA-F]{6})?$/, 'Hex like #1A2B3C').optional(),
  price: z.coerce.number().positive('Price > 0'),
  compareAtPrice: z.union([z.coerce.number().nonnegative(), z.literal('')]).optional(),
  stock: z.coerce.number().int().min(0),
  isActive: z.boolean(),
  image: z.string().optional(),
}).refine((v) => !v.compareAtPrice || Number(v.compareAtPrice) >= v.price, { message: 'MRP must be ≥ price', path: ['compareAtPrice'] });

const schema = z.object({
  name: z.string().trim().min(3, 'Name is required'),
  sku: z.string().trim().min(3).regex(/^[A-Za-z0-9-]+$/, 'A-Z, 0-9 and - only'),
  slug: z.string().optional(),
  brand: z.string().min(1, 'Choose a brand'),
  category: z.string().min(1, 'Choose a category'),
  gender: z.string().optional(),
  shortDescription: z.string().max(500).optional(),
  description: z.string().max(10000).optional(),
  images: z.array(z.object({ url: z.string(), alt: z.string().optional() })),
  attributes: z.array(z.object({ key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,30}$/, 'camelCase key'), value: z.string().min(1).max(100) })),
  variants: z.array(variantSchema).min(1, 'Add at least one variant'),
  tags: z.string().optional(),
  searchKeywords: z.string().optional(),
  seoTitle: z.string().max(120).optional(),
  seoDescription: z.string().max(300).optional(),
  status: z.enum(['draft', 'active', 'inactive', 'scheduled']),
  publishAt: z.string().optional(),
  isFeatured: z.boolean(),
  isBestseller: z.boolean(),
  isNewArrival: z.boolean(),
  warranty: z.string().max(200).optional(),
  returnPolicyDays: z.coerce.number().int().min(0).max(90),
  sizeGuide: z.string().max(2000).optional(),
});

const EMPTY = {
  name: '', sku: '', slug: '', brand: '', category: '', gender: '', shortDescription: '', description: '', images: [], attributes: [],
  variants: [{ sku: '', size: '', color: '', price: '', compareAtPrice: '', stock: 0, isActive: true }], tags: '', searchKeywords: '',
  seoTitle: '', seoDescription: '', status: 'active', publishAt: '', isFeatured: false, isBestseller: false, isNewArrival: false, warranty: '', returnPolicyDays: 7, sizeGuide: '',
};

function toForm(p) {
  return {
    ...EMPTY,
    name: p.name, sku: p.sku, slug: p.slug, brand: p.brand?._id || p.brand, category: p.category?._id || p.category, gender: p.gender || '',
    shortDescription: p.shortDescription || '', description: p.description || '', images: (p.images || []).map(({ url, alt }) => ({ url, alt: alt || '' })),
    attributes: Object.entries(p.attributes || {}).map(([key, value]) => ({ key, value: String(value) })),
    variants: p.variants.map((v) => ({ _id: v._id, sku: v.sku, size: v.size || '', color: v.color || '', colorHex: v.colorHex || '', price: toRupees(v.price), compareAtPrice: v.compareAtPrice ? toRupees(v.compareAtPrice) : '', stock: v.stock, isActive: v.isActive !== false, image: v.image || '' })),
    tags: (p.tags || []).join(', '), searchKeywords: (p.searchKeywords || []).join(', '), seoTitle: p.seo?.title || '', seoDescription: p.seo?.description || '',
    status: p.status, publishAt: toDateTimeInput(p.publishAt), isFeatured: Boolean(p.isFeatured), isBestseller: Boolean(p.isBestseller), isNewArrival: Boolean(p.isNewArrival),
    warranty: p.warranty || '', returnPolicyDays: p.returnPolicyDays ?? 7, sizeGuide: p.sizeGuide || '',
  };
}

/** Form values (rupees, comma lists) -> API payload (paise, arrays). */
export function toPayload(v) {
  const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  return compact({
    name: v.name, sku: v.sku.toUpperCase(), slug: v.slug || undefined, brand: v.brand, category: v.category, gender: v.gender || null,
    shortDescription: v.shortDescription, description: v.description,
    // Backend validators require absolute URLs, so API-relative paths (/static/...) are made absolute.
    images: v.images.map((i) => compact({ url: assetUrl(i.url), alt: i.alt || v.name })),
    attributes: Object.fromEntries(v.attributes.map((a) => [a.key, a.value])),
    variants: v.variants.map((x) => compact({ _id: x._id, sku: x.sku.toUpperCase(), size: x.size || undefined, color: x.color || undefined, colorHex: x.colorHex || undefined, price: toPaise(x.price), compareAtPrice: x.compareAtPrice === '' ? undefined : toPaise(x.compareAtPrice), stock: Number(x.stock), isActive: x.isActive, image: x.image ? assetUrl(x.image) : undefined })),
    tags: list(v.tags), searchKeywords: list(v.searchKeywords), seo: compact({ title: v.seoTitle, description: v.seoDescription }),
    status: v.status, publishAt: v.publishAt ? new Date(v.publishAt).toISOString() : null,
    isFeatured: v.isFeatured, isBestseller: v.isBestseller, isNewArrival: v.isNewArrival, warranty: v.warranty, returnPolicyDays: v.returnPolicyDays, sizeGuide: v.sizeGuide,
  });
}

export default function ProductFormPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('products:write'));
  const product = useApiQuery('product', `/admin/products/${id}`, undefined, { enabled: !isNew });
  const cats = useApiQuery('categories', '/admin/categories');
  const brands = useApiQuery('brands', '/admin/brands', { limit: 200 });
  const flatCats = useMemo(() => flattenTree(cats.data?.data || []), [cats.data]);

  const { register, control, handleSubmit, reset, watch, setValue, formState: { errors, isDirty } } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const variants = useFieldArray({ control, name: 'variants' });
  const attributes = useFieldArray({ control, name: 'attributes' });
  useEffect(() => { if (product.data?.data) reset(toForm(product.data.data)); }, [product.data, reset]);

  const save = useApiMutation((payload) => (isNew ? post('/admin/products', payload) : patch(`/admin/products/${id}`, payload)), {
    invalidate: ['products', 'product', 'inventory'],
    onSuccess: (r) => { if (isNew) navigate(`/products/${r.data._id}`, { replace: true }); },
  });

  const generateVariants = () => {
    const sizes = prompt('Sizes (comma separated, blank for none)', 'S, M, L, XL');
    if (sizes === null) return;
    const colors = prompt('Colours (comma separated, blank for none)', 'Black, White');
    if (colors === null) return;
    const base = (watch('sku') || 'SKU').toUpperCase();
    const price = watch('variants.0.price') || '';
    const mrp = watch('variants.0.compareAtPrice') || '';
    const S = sizes.split(',').map((s) => s.trim()).filter(Boolean);
    const C = colors.split(',').map((s) => s.trim()).filter(Boolean);
    const rows = [];
    for (const c of C.length ? C : ['']) for (const s of S.length ? S : ['']) rows.push({ sku: [base, c.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8), s.toUpperCase().replace(/[^A-Z0-9]/g, '')].filter(Boolean).join('-'), size: s, color: c, price, compareAtPrice: mrp, stock: 0, isActive: true });
    variants.replace(rows);
  };

  if (!isNew && product.isLoading) return <TableSkeleton />;
  if (!isNew && product.isError) return <ErrorState error={product.error} onRetry={product.refetch} />;
  const err = (path) => path?.message;

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(toPayload(v)))} noValidate>
      <PageHeader title={isNew ? 'New product' : watch('name') || 'Edit product'} description={!isNew && product.data?.data ? `${product.data.data.sku} · ${product.data.data.slug}` : 'Prices are entered in rupees'} actions={(
        <>
          <Link to="/products" className="btn-secondary"><ArrowLeft className="h-4 w-4" />Back</Link>
          {canWrite && <button type="submit" className="btn-primary" disabled={save.isPending || (!isNew && !isDirty)}>{save.isPending && <Spinner />}{isNew ? 'Create product' : 'Save changes'}</button>}
        </>
      )} />
      <fieldset disabled={!canWrite} className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Basic information">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name *" error={err(errors.name)} className="sm:col-span-2">{(i) => <input id={i} className="input" {...register('name')} />}</Field>
              <Field label="Product SKU *" error={err(errors.sku)}>{(i) => <input id={i} className="input font-mono uppercase" {...register('sku')} />}</Field>
              <Field label="Slug" hint="Generated from the name when empty">{(i) => <input id={i} className="input" {...register('slug')} />}</Field>
              <Field label="Brand *" error={err(errors.brand)}>{(i) => (
                <select id={i} className="input" {...register('brand')}><option value="">Select brand</option>{(brands.data?.data || []).map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</select>
              )}</Field>
              <Field label="Category *" error={err(errors.category)}>{(i) => (
                <select id={i} className="input" {...register('category')}><option value="">Select category</option>{flatCats.map((c) => <option key={c._id} value={c._id}>{c.label}</option>)}</select>
              )}</Field>
              <Field label="Gender">{(i) => <select id={i} className="input" {...register('gender')}><option value="">Not applicable</option>{['men', 'women', 'kids', 'unisex'].map((g) => <option key={g} value={g}>{g}</option>)}</select>}</Field>
              <Field label="Return window (days)" error={err(errors.returnPolicyDays)}>{(i) => <input id={i} type="number" min="0" max="90" className="input" {...register('returnPolicyDays')} />}</Field>
              <Field label="Short description" className="sm:col-span-2">{(i) => <textarea id={i} rows={2} className="input" {...register('shortDescription')} />}</Field>
              <Field label="Description" className="sm:col-span-2">{(i) => <textarea id={i} rows={6} className="input" {...register('description')} />}</Field>
            </div>
          </Card>

          <Card title="Images">
            <Controller control={control} name="images" render={({ field }) => <ImageUploader value={field.value} onChange={field.onChange} />} />
          </Card>

          <Card title="Variants, pricing & stock" actions={(
            <div className="flex gap-2">
              <button type="button" className="btn-ghost text-xs" onClick={generateVariants}><Wand2 className="h-3.5 w-3.5" />Generate</button>
              <button type="button" className="btn-secondary text-xs" onClick={() => variants.append({ sku: '', size: '', color: '', price: '', compareAtPrice: '', stock: 0, isActive: true })}><Plus className="h-3.5 w-3.5" />Add variant</button>
            </div>
          )} bodyClass="p-0">
            {errors.variants?.message && <p className="px-4 pt-3 text-xs text-red-600">{errors.variants.message}</p>}
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50"><tr>{['SKU', 'Size', 'Colour', 'Price ₹', 'MRP ₹', 'Stock', 'Active', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {variants.fields.map((fv, i) => {
                    const e = errors.variants?.[i] || {};
                    return (
                      <tr key={fv.id} className="border-t border-slate-100 align-top">
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} SKU`} className={`input font-mono text-xs uppercase ${e.sku ? 'border-red-400' : ''}`} {...register(`variants.${i}.sku`)} />{e.sku && <p className="text-[11px] text-red-600">{e.sku.message}</p>}</td>
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} size`} className="input w-20" {...register(`variants.${i}.size`)} /></td>
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} colour`} className="input w-28" {...register(`variants.${i}.color`)} /></td>
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} price`} type="number" step="0.01" className={`input w-28 ${e.price ? 'border-red-400' : ''}`} {...register(`variants.${i}.price`)} />{e.price && <p className="text-[11px] text-red-600">{e.price.message}</p>}</td>
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} MRP`} type="number" step="0.01" className={`input w-28 ${e.compareAtPrice ? 'border-red-400' : ''}`} {...register(`variants.${i}.compareAtPrice`)} />{e.compareAtPrice && <p className="text-[11px] text-red-600">{e.compareAtPrice.message}</p>}</td>
                        <td className="p-1.5"><input aria-label={`Variant ${i + 1} stock`} type="number" min="0" className="input w-20" {...register(`variants.${i}.stock`)} /></td>
                        <td className="p-1.5 pt-3"><Controller control={control} name={`variants.${i}.isActive`} render={({ field }) => <Toggle checked={field.value} onChange={field.onChange} />} /></td>
                        <td className="p-1.5"><button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Remove variant ${i + 1}`} disabled={variants.fields.length === 1} onClick={() => variants.remove(i)}><Trash2 className="h-4 w-4" /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-2 text-xs text-slate-400">Stock changes saved here are recorded as inventory adjustments. Use Inventory for restocks with supplier references.</p>
          </Card>

          <Card title="Attributes" actions={<button type="button" className="btn-secondary text-xs" onClick={() => attributes.append({ key: '', value: '' })}><Plus className="h-3.5 w-3.5" />Add</button>}>
            {!attributes.fields.length && <p className="text-sm text-slate-500">e.g. material: Cotton, fit: Slim, ram: 16GB. Attributes power category filters and search.</p>}
            <div className="space-y-2">
              {attributes.fields.map((fa, i) => (
                <div key={fa.id} className="flex gap-2">
                  <input aria-label="Attribute key" placeholder="key" className={`input w-40 ${errors.attributes?.[i]?.key ? 'border-red-400' : ''}`} {...register(`attributes.${i}.key`)} />
                  <input aria-label="Attribute value" placeholder="value" className="input flex-1" {...register(`attributes.${i}.value`)} />
                  <button type="button" className="btn-ghost p-2 text-red-600" aria-label="Remove attribute" onClick={() => attributes.remove(i)}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Visibility">
            <div className="space-y-3">
              <Field label="Status">{(i) => <select id={i} className="input" {...register('status')}>{['active', 'draft', 'inactive', 'scheduled'].map((s) => <option key={s} value={s}>{s}</option>)}</select>}</Field>
              <Field label="Publish at" hint="Future date schedules publication automatically">{(i) => <input id={i} type="datetime-local" className="input" {...register('publishAt')} />}</Field>
              {['isFeatured', 'isBestseller', 'isNewArrival'].map((n) => (
                <Controller key={n} control={control} name={n} render={({ field }) => <Toggle checked={field.value} onChange={field.onChange} label={{ isFeatured: 'Featured', isBestseller: 'Bestseller', isNewArrival: 'New arrival' }[n]} />} />
              ))}
            </div>
          </Card>
          <Card title="Search & SEO">
            <div className="space-y-3">
              <Field label="Tags" hint="Comma separated">{(i) => <input id={i} className="input" {...register('tags')} />}</Field>
              <Field label="Search keywords" hint="Comma separated">{(i) => <input id={i} className="input" {...register('searchKeywords')} />}</Field>
              <Field label="SEO title">{(i) => <input id={i} className="input" {...register('seoTitle')} />}</Field>
              <Field label="SEO description">{(i) => <textarea id={i} rows={3} className="input" {...register('seoDescription')} />}</Field>
            </div>
          </Card>
          <Card title="Extra details">
            <div className="space-y-3">
              <Field label="Warranty">{(i) => <input id={i} className="input" {...register('warranty')} />}</Field>
              <Field label="Size guide">{(i) => <textarea id={i} rows={3} className="input" {...register('sizeGuide')} />}</Field>
            </div>
          </Card>
          {!isNew && <button type="button" className="btn-ghost w-full text-xs" onClick={() => setValue('status', 'inactive', { shouldDirty: true })}>Deactivate (set inactive)</button>}
        </div>
      </fieldset>
    </form>
  );
}
