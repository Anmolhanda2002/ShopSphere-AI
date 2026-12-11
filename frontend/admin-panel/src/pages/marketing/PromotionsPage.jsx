import { useMemo, useState } from 'react';
import { Megaphone, Plus, Send } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { patch, post } from '../../services/api';
import DataTable from '../../components/DataTable';
import { BrandMultiSelect, CategoryMultiSelect, ProductPicker } from '../../components/Pickers';
import { Badge, ConfirmModal, Field, Modal, PageHeader, Spinner, Tabs } from '../../components/ui';
import { compact, formatDate, toDateTimeInput } from '../../utils/format';

export default function PromotionsPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useApiQuery('promotions', '/admin/promotions', compact({ status, page }));
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [broadcast, setBroadcast] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const cancel = useApiMutation((id) => post(`/admin/promotions/${id}/cancel`), { invalidate: ['promotions', 'products'], onSuccess: () => setCancelling(null) });

  const columns = useMemo(() => [
    { header: 'Campaign', cell: ({ row: { original: p } }) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-slate-500">{p.bannerText || p.description}</p></div> },
    { header: 'Discount', cell: ({ row }) => `${row.original.discountPercent}%` },
    { header: 'Targets', cell: ({ row: { original: p } }) => <span className="text-xs text-slate-600">{[...(p.categories || []).map((c) => c.name), ...(p.brands || []).map((b) => b.name)].join(', ') || '—'}{p.products?.length ? ` +${p.products.length} products` : ''}</span> },
    { header: 'Window', cell: ({ row: { original: p } }) => <span className="whitespace-nowrap text-xs">{formatDate(p.startsAt, true)} → {formatDate(p.endsAt, true)}</span> },
    { header: 'Products', cell: ({ row }) => row.original.affectedProducts || '—' },
    { header: 'Status', cell: ({ row }) => <Badge status={row.original.status} /> },
    { header: '', id: 'a', cell: ({ row: { original: p } }) => ['scheduled', 'active'].includes(p.status) && (
      <div className="flex justify-end gap-1">
        {p.status === 'scheduled' && <button type="button" className="btn-secondary text-xs" onClick={() => setEditing(p)}>Edit</button>}
        <button type="button" className="btn-secondary text-xs" onClick={() => setCancelling(p)}>Cancel</button>
      </div>
    ) },
  ], []);

  return (
    <div>
      <PageHeader title="Promotions" description="Time-boxed price campaigns. Prices are applied and restored automatically by the scheduler." actions={(
        <>
          <button type="button" className="btn-secondary" onClick={() => setBroadcast(true)}><Megaphone className="h-4 w-4" />Broadcast offer</button>
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New promotion</button>
        </>
      )} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: '', label: 'All' }, ...['scheduled', 'active', 'ended', 'cancelled'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))]} />
      <div className="card"><DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No promotions" /></div>
      {creating && <PromotionModal onClose={() => setCreating(false)} />}
      {editing && <EditPromotionModal p={editing} onClose={() => setEditing(null)} />}
      {broadcast && <BroadcastModal onClose={() => setBroadcast(false)} />}
      <ConfirmModal open={Boolean(cancelling)} title="Cancel promotion?" message={cancelling?.status === 'active' ? 'Original prices will be restored immediately.' : 'The scheduled campaign will not run.'} danger confirmLabel="Cancel promotion" loading={cancel.isPending} onConfirm={() => cancel.mutate(cancelling._id)} onClose={() => setCancelling(null)} />
    </div>
  );
}

function PromotionModal({ onClose }) {
  const [v, setV] = useState({ name: '', description: '', bannerText: '', discountPercent: 20, categories: [], brands: [], products: [], startsAt: '', endsAt: '' });
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const save = useApiMutation((b) => post('/admin/promotions', b), { invalidate: ['promotions', 'products'], onSuccess: onClose });
  const submit = (e) => {
    e.preventDefault();
    save.mutate(compact({ name: v.name, description: v.description, bannerText: v.bannerText, discountPercent: Number(v.discountPercent), categories: v.categories, brands: v.brands, products: v.products.map((p) => p._id), startsAt: v.startsAt && new Date(v.startsAt).toISOString(), endsAt: v.endsAt && new Date(v.endsAt).toISOString() }));
  };
  return (
    <Modal open size="max-w-2xl" title="New promotion" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="promo-form" className="btn-primary" disabled={save.isPending}>{save.isPending && <Spinner />}Schedule</button></>}>
      <form id="promo-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name *">{(i) => <input id={i} required minLength={3} className="input" value={v.name} onChange={set('name')} />}</Field>
        <Field label="Discount % *">{(i) => <input id={i} required type="number" min="1" max="90" className="input" value={v.discountPercent} onChange={set('discountPercent')} />}</Field>
        <Field label="Starts *">{(i) => <input id={i} required type="datetime-local" className="input" value={v.startsAt} onChange={set('startsAt')} />}</Field>
        <Field label="Ends *">{(i) => <input id={i} required type="datetime-local" className="input" value={v.endsAt} onChange={set('endsAt')} />}</Field>
        <Field label="Banner text" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.bannerText} onChange={set('bannerText')} />}</Field>
        <Field label="Description" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.description} onChange={set('description')} />}</Field>
        <div className="sm:col-span-2"><CategoryMultiSelect value={v.categories} onChange={set('categories')} /></div>
        <div className="sm:col-span-2"><BrandMultiSelect value={v.brands} onChange={set('brands')} /></div>
        <div className="sm:col-span-2"><ProductPicker value={v.products} onChange={set('products')} /></div>
      </form>
    </Modal>
  );
}

function BroadcastModal({ onClose }) {
  const [v, setV] = useState({ title: '', body: '', link: '/products' });
  const send = useApiMutation((b) => post('/admin/notifications/broadcast-offer', b), { success: (r) => `Offer sent to ${r.data.recipients} opted-in customers`, onSuccess: onClose });
  return (
    <Modal open title="Broadcast an offer" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={send.isPending || v.title.length < 3 || v.body.length < 3} onClick={() => send.mutate(compact(v))}>{send.isPending ? <Spinner /> : <Send className="h-4 w-4" />}Send</button></>}>
      <p className="mb-3 text-sm text-slate-600">Sent as in-app, push and email notifications only to customers who opted in to marketing.</p>
      <div className="space-y-3">
        <Field label="Title">{(i) => <input id={i} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
        <Field label="Message">{(i) => <textarea id={i} rows={3} className="input" value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />}</Field>
        <Field label="Link (internal path)">{(i) => <input id={i} className="input" value={v.link} onChange={(e) => setV({ ...v, link: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

/** Only scheduled promotions can be edited (backend rule). PATCH accepts only name/description/bannerText/discountPercent/startsAt/endsAt (targets are fixed after creation). */
function EditPromotionModal({ p, onClose }) {
  const [v, setV] = useState({ name: p.name, description: p.description || '', bannerText: p.bannerText || '', discountPercent: p.discountPercent, startsAt: toDateTimeInput(p.startsAt), endsAt: toDateTimeInput(p.endsAt) });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = useApiMutation((b) => patch(`/admin/promotions/${p._id}`, b), { invalidate: ['promotions', 'products'], onSuccess: onClose });
  const invalid = v.name.trim().length < 3 || !v.startsAt || !v.endsAt || new Date(v.endsAt) <= new Date(v.startsAt);
  const submit = () => save.mutate(compact({ name: v.name.trim(), description: v.description, bannerText: v.bannerText, discountPercent: Number(v.discountPercent), startsAt: new Date(v.startsAt).toISOString(), endsAt: new Date(v.endsAt).toISOString() }));
  return (
    <Modal open size="max-w-xl" title={`Edit ${p.name}`} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={invalid || save.isPending} onClick={submit}>{save.isPending && <Spinner />}Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">{(i) => <input id={i} className="input" value={v.name} onChange={set('name')} />}</Field>
        <Field label="Discount %">{(i) => <input id={i} type="number" min="1" max="90" className="input" value={v.discountPercent} onChange={set('discountPercent')} />}</Field>
        <Field label="Starts">{(i) => <input id={i} type="datetime-local" className="input" value={v.startsAt} onChange={set('startsAt')} />}</Field>
        <Field label="Ends" error={v.endsAt && v.startsAt && new Date(v.endsAt) <= new Date(v.startsAt) ? 'Must be after start' : undefined}>{(i) => <input id={i} type="datetime-local" className="input" value={v.endsAt} onChange={set('endsAt')} />}</Field>
        <Field label="Banner text" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.bannerText} onChange={set('bannerText')} />}</Field>
        <Field label="Description" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.description} onChange={set('description')} />}</Field>
      </div>
    </Modal>
  );
}
