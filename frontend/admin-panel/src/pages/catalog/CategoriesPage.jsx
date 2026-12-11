import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { del, patch, post } from '../../services/api';
import { Badge, ConfirmModal, Field, Modal, PageHeader, QueryState, Spinner, Toggle, EmptyState } from '../../components/ui';
import ImageUploader from '../../components/ImageUploader';
import { assetUrl, compact } from '../../utils/format';
import { flattenTree } from '../../utils/tree';
import { FILTER_KEY_PRESETS } from '../../constants';
import { useAuthStore } from '../../store/authStore';

const blank = { name: '', slug: '', description: '', parent: '', image: '', isActive: true, isFeatured: false, taxRateBp: 1800, gender: '', filters: [], synonyms: '', seoTitle: '', seoDescription: '' };

export default function CategoriesPage() {
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('categories:write'));
  const q = useApiQuery('categories', '/admin/categories');
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const flat = useMemo(() => flattenTree(q.data?.data || []), [q.data]);
  const inv = ['categories'];
  const toggle = useApiMutation(({ id, body }) => patch(`/admin/categories/${id}`, body), { invalidate: inv });
  const remove = useApiMutation((id) => del(`/admin/categories/${id}`), { invalidate: inv, onSuccess: () => setRemoving(null) });
  const reorder = useApiMutation((items) => post('/admin/categories/reorder', { items }), { invalidate: inv, success: 'Order saved' });

  const move = (node, dir) => {
    const siblings = flat.filter((c) => String(c.parent || '') === String(node.parent || '')).sort((a, b) => a.sortOrder - b.sortOrder);
    const i = siblings.findIndex((s) => s._id === node._id);
    const j = i + dir;
    if (j < 0 || j >= siblings.length) return;
    const arr = [...siblings];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    reorder.mutate(arr.map((s, k) => ({ id: s._id, sortOrder: k })));
  };

  return (
    <div>
      <PageHeader title="Categories" description="Hierarchy, filters and SEO. Changes appear on the storefront immediately." actions={canWrite && <button type="button" className="btn-primary" onClick={() => setEditing({ ...blank })}><Plus className="h-4 w-4" />New category</button>} />
      <div className="card">
        <QueryState query={q} isEmpty={(d) => !d.data.length} empty={<EmptyState title="No categories yet" />}>
          {() => (
            <ul className="divide-y divide-slate-100">
              {flat.map((c) => (
                <li key={c._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5" style={{ paddingLeft: `${16 + c.depth * 28}px` }}>
                  {c.image ? <img src={assetUrl(c.image)} alt="" className="h-9 w-9 rounded object-cover" /> : <div className="h-9 w-9 rounded bg-slate-100" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.name} {c.gender && <Badge tone="violet">{c.gender} collection</Badge>}</p>
                    <p className="text-xs text-slate-400">/{c.slug} · {c.productCount ?? 0} products · {c.filters?.length || 0} filters · GST {(c.taxRateBp ?? 0) / 100}%</p>
                  </div>
                  {c.isFeatured && <Badge tone="amber">Featured</Badge>}
                  {canWrite ? <Toggle checked={c.isActive} onChange={(v) => toggle.mutate({ id: c._id, body: { isActive: v } })} label={c.isActive ? 'Active' : 'Inactive'} /> : <Badge status={c.isActive ? 'active' : 'inactive'} />}
                  {canWrite && (
                    <div className="flex gap-1">
                      <button type="button" className="btn-ghost p-1.5" aria-label={`Move ${c.name} up`} onClick={() => move(c, -1)}><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" className="btn-ghost p-1.5" aria-label={`Move ${c.name} down`} onClick={() => move(c, 1)}><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" className="btn-ghost p-1.5" aria-label={`Add subcategory to ${c.name}`} onClick={() => setEditing({ ...blank, parent: c._id })}><Plus className="h-4 w-4" /></button>
                      <button type="button" className="btn-ghost p-1.5" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ ...blank, ...c, parent: c.parent || '', gender: c.gender || '', synonyms: (c.synonyms || []).join(', '), seoTitle: c.seo?.title || '', seoDescription: c.seo?.description || '', filters: c.filters || [] })}><Pencil className="h-4 w-4" /></button>
                      <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${c.name}`} onClick={() => setRemoving(c)}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </div>
      {editing && <CategoryModal initial={editing} flat={flat} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete category?" message={`Delete "${removing?.name}"? Categories with products or subcategories cannot be deleted — deactivate them instead.`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

function CategoryModal({ initial, flat, onClose }) {
  const [v, setV] = useState(initial);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const isEdit = Boolean(initial._id);
  const save = useApiMutation((body) => (isEdit ? patch(`/admin/categories/${initial._id}`, body) : post('/admin/categories', body)), { invalidate: ['categories'], onSuccess: onClose });
  const submit = (e) => {
    e.preventDefault();
    save.mutate(compact({
      name: v.name, slug: v.slug || undefined, description: v.description, parent: v.parent || null, image: v.image ? assetUrl(v.image) : undefined, isActive: v.isActive, isFeatured: v.isFeatured,
      taxRateBp: Number(v.taxRateBp), gender: v.gender || null, filters: v.filters.filter((f) => f.key && f.label),
      synonyms: String(v.synonyms || '').split(',').map((s) => s.trim()).filter(Boolean), seo: compact({ title: v.seoTitle, description: v.seoDescription }),
    }));
  };
  const descendants = new Set(isEdit ? flat.filter((c) => (c.ancestors || []).map(String).includes(initial._id)).map((c) => c._id) : []);
  return (
    <Modal open title={isEdit ? `Edit ${initial.name}` : 'New category'} onClose={onClose} size="max-w-2xl" footer={(
      <><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="cat-form" className="btn-primary" disabled={save.isPending}>{save.isPending && <Spinner />}Save</button></>
    )}>
      <form id="cat-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name *">{(i) => <input id={i} required className="input" value={v.name} onChange={set('name')} />}</Field>
        <Field label="Slug" hint="Generated when empty">{(i) => <input id={i} className="input" value={v.slug} onChange={set('slug')} />}</Field>
        <Field label="Parent category">{(i) => (
          <select id={i} className="input" value={v.parent} onChange={set('parent')}>
            <option value="">— Top level —</option>
            {flat.filter((c) => c._id !== initial._id && !descendants.has(c._id)).map((c) => <option key={c._id} value={c._id}>{c.label}</option>)}
          </select>
        )}</Field>
        <Field label="GST rate (basis points)" hint="1800 = 18%, prices are tax-inclusive">{(i) => <input id={i} type="number" min="0" max="2800" className="input" value={v.taxRateBp} onChange={set('taxRateBp')} />}</Field>
        <Field label="Gender collection" hint="Makes this a Men/Women/Kids collection of its parent">{(i) => <select id={i} className="input" value={v.gender} onChange={set('gender')}><option value="">None</option><option value="men">Men</option><option value="women">Women</option><option value="kids">Kids</option></select>}</Field>
        <Field label="Synonyms" hint="Used by search & voice, comma separated">{(i) => <input id={i} className="input" value={v.synonyms} onChange={set('synonyms')} />}</Field>
        <Field label="Description" className="sm:col-span-2">{(i) => <textarea id={i} rows={2} className="input" value={v.description || ''} onChange={set('description')} />}</Field>
        <div className="sm:col-span-2">
          <p className="label">Image</p>
          <ImageUploader multiple={false} folder="categories" value={v.image ? [{ url: v.image }] : []} onChange={(imgs) => setV({ ...v, image: imgs[0]?.url || '' })} />
        </div>
        <div className="flex gap-6 sm:col-span-2">
          <Toggle checked={v.isActive} onChange={set('isActive')} label="Active" />
          <Toggle checked={v.isFeatured} onChange={set('isFeatured')} label="Featured on home page" />
        </div>
        <div className="sm:col-span-2">
          <div className="mb-1 flex items-center justify-between"><p className="label mb-0">Listing filters</p>
            <button type="button" className="btn-ghost text-xs" onClick={() => setV({ ...v, filters: [...v.filters, { key: 'brand', label: 'Brand', type: 'multi' }] })}><Plus className="h-3.5 w-3.5" />Add filter</button></div>
          <p className="mb-2 text-xs text-slate-400">Empty = inherit from parent. Attribute filters use <code>attr.&lt;key&gt;</code>, e.g. attr.ram.</p>
          {v.filters.map((f, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <input aria-label="Filter key" list="filter-keys" className="input w-40" value={f.key} onChange={(e) => setV({ ...v, filters: v.filters.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })} />
              <input aria-label="Filter label" className="input flex-1" value={f.label} onChange={(e) => setV({ ...v, filters: v.filters.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <select aria-label="Filter type" className="input w-28" value={f.type} onChange={(e) => setV({ ...v, filters: v.filters.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })}><option>multi</option><option>range</option><option>boolean</option></select>
              <button type="button" className="btn-ghost p-2 text-red-600" aria-label="Remove filter" onClick={() => setV({ ...v, filters: v.filters.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <datalist id="filter-keys">{FILTER_KEY_PRESETS.map((k) => <option key={k} value={k} />)}</datalist>
        </div>
        <Field label="SEO title">{(i) => <input id={i} className="input" value={v.seoTitle} onChange={set('seoTitle')} />}</Field>
        <Field label="SEO description">{(i) => <input id={i} className="input" value={v.seoDescription} onChange={set('seoDescription')} />}</Field>
      </form>
    </Modal>
  );
}
