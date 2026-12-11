import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { useDebounce } from '../../hooks/useDebounce';
import { del, patch, post } from '../../services/api';
import DataTable from '../../components/DataTable';
import ImageUploader from '../../components/ImageUploader';
import { Badge, ConfirmModal, Field, Modal, PageHeader, Spinner, Toggle } from '../../components/ui';
import { assetUrl, compact } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';

export default function BrandsPage() {
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('brands:write'));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search);
  const query = useApiQuery('brands', '/admin/brands', compact({ q, page, limit: 50 }));
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const toggle = useApiMutation(({ id, body }) => patch(`/admin/brands/${id}`, body), { invalidate: ['brands'] });
  const remove = useApiMutation((id) => del(`/admin/brands/${id}`), { invalidate: ['brands'], onSuccess: () => setRemoving(null) });

  const columns = useMemo(() => [
    { header: 'Brand', cell: ({ row: { original: b } }) => (
      <div className="flex items-center gap-3">
        {b.logo ? <img src={assetUrl(b.logo)} alt="" className="h-9 w-9 rounded object-cover" /> : <div className="h-9 w-9 rounded bg-slate-100" />}
        <div><p className="font-medium">{b.name}</p><p className="text-xs text-slate-400">/{b.slug}</p></div>
      </div>
    ) },
    { header: 'Seller', cell: ({ row }) => <span className="text-slate-600">{row.original.seller?.name || '—'}</span> },
    { header: 'Products', cell: ({ row: { original: b } }) => <Link className="text-brand-600 hover:underline" to={`/products?brand=${b._id}`}>{b.productCount ?? 0} products</Link> },
    { header: 'Status', cell: ({ row: { original: b } }) => (canWrite ? <Toggle checked={b.isActive} onChange={(v) => toggle.mutate({ id: b._id, body: { isActive: v } })} label={b.isActive ? 'Active' : 'Inactive'} /> : <Badge status={b.isActive ? 'active' : 'inactive'} />) },
    { header: 'Featured', cell: ({ row }) => (row.original.isFeatured ? <Badge tone="amber">Featured</Badge> : '—') },
    { header: '', id: 'a', cell: ({ row: { original: b } }) => canWrite && (
      <div className="flex justify-end gap-1">
        <button type="button" className="btn-ghost p-1.5" aria-label={`Edit ${b.name}`} onClick={() => setEditing(b)}><Pencil className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${b.name}`} onClick={() => setRemoving(b)}><Trash2 className="h-4 w-4" /></button>
      </div>
    ) },
  ], [canWrite, toggle]);

  return (
    <div>
      <PageHeader title="Brands" actions={canWrite && <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus className="h-4 w-4" />New brand</button>} />
      <div className="card">
        <div className="border-b border-slate-100 p-3"><input className="input max-w-xs" aria-label="Search brands" placeholder="Search brands…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No brands found" />
      </div>
      {editing && <BrandModal initial={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete brand?" message={`Brands with products cannot be deleted — deactivate "${removing?.name}" instead.`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

function BrandModal({ initial, onClose }) {
  const [v, setV] = useState({ name: '', description: '', website: '', logo: '', isActive: true, isFeatured: false, ...initial, sellerName: initial.seller?.name || '', sellerLocation: initial.seller?.location || '' });
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const isEdit = Boolean(initial._id);
  const save = useApiMutation((body) => (isEdit ? patch(`/admin/brands/${initial._id}`, body) : post('/admin/brands', body)), { invalidate: ['brands'], onSuccess: onClose });
  const submit = (e) => {
    e.preventDefault();
    save.mutate(compact({ name: v.name, description: v.description, website: v.website, logo: v.logo ? assetUrl(v.logo) : undefined, isActive: v.isActive, isFeatured: v.isFeatured, seller: compact({ name: v.sellerName, location: v.sellerLocation }) }));
  };
  return (
    <Modal open title={isEdit ? `Edit ${initial.name}` : 'New brand'} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="brand-form" className="btn-primary" disabled={save.isPending}>{save.isPending && <Spinner />}Save</button></>}>
      <form id="brand-form" onSubmit={submit} className="space-y-3">
        <Field label="Name *">{(i) => <input id={i} required className="input" value={v.name} onChange={set('name')} />}</Field>
        <Field label="Description">{(i) => <textarea id={i} rows={3} className="input" value={v.description || ''} onChange={set('description')} />}</Field>
        <Field label="Website">{(i) => <input id={i} type="url" className="input" value={v.website || ''} onChange={set('website')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Seller name">{(i) => <input id={i} className="input" value={v.sellerName} onChange={set('sellerName')} />}</Field>
          <Field label="Seller location">{(i) => <input id={i} className="input" value={v.sellerLocation} onChange={set('sellerLocation')} />}</Field>
        </div>
        <div><p className="label">Logo</p><ImageUploader multiple={false} folder="brands" value={v.logo ? [{ url: v.logo }] : []} onChange={(imgs) => setV({ ...v, logo: imgs[0]?.url || '' })} /></div>
        <div className="flex gap-6"><Toggle checked={v.isActive} onChange={set('isActive')} label="Active" /><Toggle checked={v.isFeatured} onChange={set('isFeatured')} label="Featured" /></div>
      </form>
    </Modal>
  );
}
