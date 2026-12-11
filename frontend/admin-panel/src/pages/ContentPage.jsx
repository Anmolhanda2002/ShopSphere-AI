import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../hooks/useApi';
import { del, patch, post, put } from '../services/api';
import ImageUploader from '../components/ImageUploader';
import { Badge, Card, ConfirmModal, EmptyState, Field, Modal, PageHeader, QueryState, Spinner, Tabs, Toggle } from '../components/ui';
import { assetUrl, compact, formatDate, humanize, toDateTimeInput } from '../utils/format';
import { SECTION_TYPES } from '../constants';
import { toast } from '../store/toastStore';

export default function ContentPage() {
  const [tab, setTab] = useState('sections');
  return (
    <div>
      <PageHeader title="Content" description="Home page, banners, static pages and site settings — changes go live without code changes" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'sections', label: 'Home sections' }, { value: 'banners', label: 'Banners' }, { value: 'pages', label: 'Static pages' }, { value: 'settings', label: 'Settings' }]} />
      {tab === 'sections' && <SectionsTab />}
      {tab === 'banners' && <BannersTab />}
      {tab === 'pages' && <PagesTab />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

function SectionsTab() {
  const q = useApiQuery('content', '/admin/content', { kind: 'home_section' });
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const sections = useMemo(() => [...(q.data?.data || [])].sort((a, b) => a.sortOrder - b.sortOrder), [q.data]);
  const upsert = useApiMutation(({ key, body }) => put(`/admin/content/home_section/${key}`, body), { invalidate: ['content'] });
  const reorder = useApiMutation((items) => post('/admin/content/sections/reorder', { items }), { invalidate: ['content'], success: 'Order saved' });
  const remove = useApiMutation((id) => del(`/admin/content/${id}`), { invalidate: ['content'], onSuccess: () => setRemoving(null) });
  const move = (i, d) => {
    const a = [...sections];
    if (!a[i + d]) return;
    [a[i], a[i + d]] = [a[i + d], a[i]];
    reorder.mutate(a.map((s, k) => ({ id: s._id, sortOrder: k })));
  };
  return (
    <Card title="Home page sections (top to bottom)" bodyClass="p-0" actions={<button type="button" className="btn-secondary text-xs" onClick={() => setEditing({ key: '', title: '', sectionType: 'product_rail', config: { source: 'trending', limit: 12 }, isActive: true, isNew: true })}><Plus className="h-3.5 w-3.5" />Add section</button>}>
      <QueryState query={q} isEmpty={() => !sections.length}>
        {() => (
          <ul className="divide-y divide-slate-100">
            {sections.map((s, i) => (
              <li key={s._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="w-6 text-center text-xs text-slate-400">{i + 1}</span>
                <div className="min-w-0 flex-1"><p className="font-medium">{s.title}</p><p className="text-xs text-slate-400">{humanize(s.sectionType)} · {s.key}</p></div>
                <Toggle checked={s.isActive} onChange={(v) => upsert.mutate({ key: s.key, body: { isActive: v } })} label={s.isActive ? 'Visible' : 'Hidden'} />
                <button type="button" className="btn-ghost p-1.5" aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button>
                <button type="button" className="btn-ghost p-1.5" aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button>
                <button type="button" className="btn-ghost p-1.5" aria-label={`Edit ${s.title}`} onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></button>
                <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${s.title}`} onClick={() => setRemoving(s)}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {editing && <SectionModal s={editing} nextOrder={sections.length} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete section?" message={`Remove "${removing?.title}" from the home page?`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </Card>
  );
}

function SectionModal({ s, nextOrder, onClose }) {
  const [v, setV] = useState({ key: s.key, title: s.title || '', sectionType: s.sectionType || 'product_rail', isActive: s.isActive ?? true, config: JSON.stringify(s.config || {}, null, 2) });
  const [err, setErr] = useState('');
  const save = useApiMutation(({ key, body }) => put(`/admin/content/home_section/${key}`, body), { invalidate: ['content'], onSuccess: onClose });
  const submit = () => {
    let config;
    try { config = JSON.parse(v.config || '{}'); } catch { setErr('Config must be valid JSON'); return; }
    if (!/^[a-z0-9-_]{2,60}$/.test(v.key)) { setErr('Key: lowercase letters, numbers, - or _'); return; }
    save.mutate({ key: v.key, body: { title: v.title, sectionType: v.sectionType, isActive: v.isActive, config, ...(s.isNew ? { sortOrder: nextOrder } : {}) } });
  };
  return (
    <Modal open size="max-w-xl" title={s.isNew ? 'New home section' : `Edit ${s.title}`} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={save.isPending} onClick={submit}>{save.isPending && <Spinner />}Save</button></>}>
      <div className="space-y-3">
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <Field label="Key" hint="Unique identifier">{(i) => <input id={i} className="input" value={v.key} disabled={!s.isNew} onChange={(e) => setV({ ...v, key: e.target.value })} />}</Field>
        <Field label="Title">{(i) => <input id={i} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
        <Field label="Section type">{(i) => <select id={i} className="input" value={v.sectionType} onChange={(e) => setV({ ...v, sectionType: e.target.value })}>{SECTION_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select>}</Field>
        <Field label="Config (JSON)" hint='product_rail: {"source":"trending|bestseller|new|featured|deals","limit":12}; featured_categories: {"slugs":[...]}; testimonials: {"items":[...]}'>{(i) => <textarea id={i} rows={8} className="input font-mono text-xs" value={v.config} onChange={(e) => setV({ ...v, config: e.target.value })} />}</Field>
        <Toggle checked={v.isActive} onChange={(x) => setV({ ...v, isActive: x })} label="Visible" />
      </div>
    </Modal>
  );
}

function BannersTab() {
  const q = useApiQuery('banners', '/admin/banners');
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const toggle = useApiMutation(({ id, isActive }) => patch(`/admin/banners/${id}`, { isActive }), { invalidate: ['banners'] });
  const remove = useApiMutation((id) => del(`/admin/banners/${id}`), { invalidate: ['banners'], onSuccess: () => setRemoving(null) });
  return (
    <div>
      <div className="mb-3 flex justify-end"><button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus className="h-4 w-4" />New banner</button></div>
      <QueryState query={q} isEmpty={(d) => !d.data.length} empty={<EmptyState title="No banners" />}>
        {(d) => (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {d.data.map((b) => (
              <div key={b._id} className="card overflow-hidden">
                <div className="relative aspect-[8/3] bg-slate-100">
                  <img src={assetUrl(b.image)} alt="" className="h-full w-full object-cover" />
                  <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/60 to-transparent p-3 text-white"><p className="font-semibold">{b.title}</p><p className="text-xs opacity-90">{b.subtitle}</p></div>
                </div>
                <div className="flex items-center gap-2 p-3">
                  <Badge tone="indigo">{b.placement}</Badge>
                  <span className="flex-1 truncate text-xs text-slate-500">{b.ctaLink}{(b.startsAt || b.endsAt) && ` · ${formatDate(b.startsAt)}–${formatDate(b.endsAt)}`}</span>
                  <Toggle checked={b.isActive} onChange={(v) => toggle.mutate({ id: b._id, isActive: v })} />
                  <button type="button" className="btn-ghost p-1.5" aria-label={`Edit ${b.title}`} onClick={() => setEditing(b)}><Pencil className="h-4 w-4" /></button>
                  <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${b.title}`} onClick={() => setRemoving(b)}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </QueryState>
      {editing && <BannerModal b={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete banner?" message={`Delete "${removing?.title}"?`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

function BannerModal({ b, onClose }) {
  const isEdit = Boolean(b._id);
  const [v, setV] = useState({ title: b.title || '', subtitle: b.subtitle || '', image: b.image || '', ctaLabel: b.ctaLabel || '', ctaLink: b.ctaLink || '/products', placement: b.placement || 'hero', theme: b.theme || 'dark', sortOrder: b.sortOrder ?? 0, isActive: b.isActive ?? true, startsAt: toDateTimeInput(b.startsAt), endsAt: toDateTimeInput(b.endsAt) });
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const save = useApiMutation((body) => (isEdit ? patch(`/admin/banners/${b._id}`, body) : post('/admin/banners', body)), { invalidate: ['banners'], onSuccess: onClose });
  const submit = () => {
    if (!v.image) return toast.error('Upload a banner image');
    if (v.ctaLink && !v.ctaLink.startsWith('/')) return toast.error('Links must be internal paths starting with /');
    save.mutate(compact({ ...v, image: assetUrl(v.image), sortOrder: Number(v.sortOrder), startsAt: v.startsAt ? new Date(v.startsAt).toISOString() : null, endsAt: v.endsAt ? new Date(v.endsAt).toISOString() : null }));
    return undefined;
  };
  return (
    <Modal open size="max-w-xl" title={isEdit ? 'Edit banner' : 'New banner'} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={save.isPending} onClick={submit}>{save.isPending && <Spinner />}Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title *" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.title} onChange={set('title')} />}</Field>
        <Field label="Subtitle" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.subtitle} onChange={set('subtitle')} />}</Field>
        <div className="sm:col-span-2"><p className="label">Image *</p><ImageUploader multiple={false} endpoint="/admin/uploads/content-images" folder="banners" value={v.image ? [{ url: v.image }] : []} onChange={(imgs) => setV({ ...v, image: imgs[0]?.url || '' })} /></div>
        <Field label="Button label">{(i) => <input id={i} className="input" value={v.ctaLabel} onChange={set('ctaLabel')} />}</Field>
        <Field label="Button link" hint="Internal path, e.g. /products?category=fashion">{(i) => <input id={i} className="input" value={v.ctaLink} onChange={set('ctaLink')} />}</Field>
        <Field label="Placement">{(i) => <select id={i} className="input" value={v.placement} onChange={set('placement')}>{['hero', 'promo', 'seasonal', 'offer'].map((p) => <option key={p}>{p}</option>)}</select>}</Field>
        <Field label="Text theme">{(i) => <select id={i} className="input" value={v.theme} onChange={set('theme')}><option value="dark">Light text on dark</option><option value="light">Dark text on light</option></select>}</Field>
        <Field label="Starts">{(i) => <input id={i} type="datetime-local" className="input" value={v.startsAt} onChange={set('startsAt')} />}</Field>
        <Field label="Ends">{(i) => <input id={i} type="datetime-local" className="input" value={v.endsAt} onChange={set('endsAt')} />}</Field>
        <Field label="Sort order">{(i) => <input id={i} type="number" className="input" value={v.sortOrder} onChange={set('sortOrder')} />}</Field>
        <div className="flex items-end pb-2"><Toggle checked={v.isActive} onChange={set('isActive')} label="Active" /></div>
      </div>
    </Modal>
  );
}

function PagesTab() {
  const q = useApiQuery('content', '/admin/content', { kind: 'page' });
  const [selected, setSelected] = useState(null);
  const [v, setV] = useState(null);
  const pages = q.data?.data || [];
  useEffect(() => { if (selected) setV({ title: selected.title || '', body: selected.body || '', isActive: selected.isActive, seoTitle: selected.seo?.title || '', seoDescription: selected.seo?.description || '', key: selected.key }); }, [selected]);
  const save = useApiMutation(({ key, body }) => put(`/admin/content/page/${key}`, body), { invalidate: ['content'], success: 'Page saved — knowledge base sync started' });
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title="Pages" bodyClass="p-0" actions={<button type="button" className="btn-ghost text-xs" onClick={() => { const key = prompt('Page slug (e.g. careers)'); if (key && /^[a-z0-9-_]{2,60}$/.test(key)) setSelected({ key, title: humanize(key), body: '', isActive: true }); }}><Plus className="h-3.5 w-3.5" />New</button>}>
        <QueryState query={q}>
          {() => (
            <ul className="divide-y divide-slate-100">
              {pages.map((p) => <li key={p._id}><button type="button" onClick={() => setSelected(p)} className={`w-full px-4 py-2.5 text-left text-sm hover:bg-slate-50 ${selected?.key === p.key ? 'bg-brand-50 text-brand-700' : ''}`}>{p.title}<span className="block text-xs text-slate-400">/pages/{p.key} · {formatDate(p.updatedAt)}</span></button></li>)}
            </ul>
          )}
        </QueryState>
      </Card>
      <div className="lg:col-span-2">
        {!v ? <Card><EmptyState title="Select a page to edit" description="Policy pages are automatically re-indexed into the AI knowledge base when saved." /></Card> : (
          <Card title={`Editing /pages/${v.key}`} actions={<button type="button" className="btn-primary" disabled={save.isPending} onClick={() => save.mutate({ key: v.key, body: { title: v.title, body: v.body, isActive: v.isActive, seo: compact({ title: v.seoTitle, description: v.seoDescription }) } })}>{save.isPending && <Spinner />}Save page</button>}>
            <div className="space-y-3">
              <Field label="Title">{(i) => <input id={i} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
              <Field label="Content (Markdown headings and paragraphs; rendered as text, never raw HTML)">{(i) => <textarea id={i} rows={18} className="input font-mono text-xs" value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />}</Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="SEO title">{(i) => <input id={i} className="input" value={v.seoTitle} onChange={(e) => setV({ ...v, seoTitle: e.target.value })} />}</Field>
                <Field label="SEO description">{(i) => <input id={i} className="input" value={v.seoDescription} onChange={(e) => setV({ ...v, seoDescription: e.target.value })} />}</Field>
              </div>
              <Toggle checked={v.isActive} onChange={(x) => setV({ ...v, isActive: x })} label="Published" />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function SettingsTab() {
  const q = useApiQuery('content', '/admin/content', { kind: 'setting' });
  const settings = useMemo(() => Object.fromEntries((q.data?.data || []).map((b) => [b.key, b.config || {}])), [q.data]);
  const save = useApiMutation(({ key, config }) => put(`/admin/content/setting/${key}`, { config }), { invalidate: ['content'] });
  const [ann, setAnn] = useState(null);
  const [contact, setContact] = useState(null);
  const [footer, setFooter] = useState('');
  useEffect(() => {
    if (!q.data) return;
    setAnn({ text: '', link: '', enabled: true, ...settings.announcement });
    setContact({ email: '', phone: '', hours: '', address: '', ...settings.contact });
    setFooter(JSON.stringify(settings.footer || { columns: [], copyright: '' }, null, 2));
  }, [q.data, settings]);
  if (q.isLoading || !ann) return <Spinner />;
  const saveFooter = () => { try { save.mutate({ key: 'footer', config: JSON.parse(footer) }); } catch { toast.error('Footer config must be valid JSON'); } };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Announcement bar" actions={<button type="button" className="btn-primary" onClick={() => save.mutate({ key: 'announcement', config: ann })}>Save</button>}>
        <div className="space-y-3">
          <Field label="Text">{(i) => <input id={i} className="input" value={ann.text} onChange={(e) => setAnn({ ...ann, text: e.target.value })} />}</Field>
          <Field label="Link (internal path)">{(i) => <input id={i} className="input" value={ann.link} onChange={(e) => setAnn({ ...ann, link: e.target.value })} />}</Field>
          <Toggle checked={ann.enabled} onChange={(x) => setAnn({ ...ann, enabled: x })} label="Show announcement bar" />
        </div>
      </Card>
      <Card title="Contact information" actions={<button type="button" className="btn-primary" onClick={() => save.mutate({ key: 'contact', config: contact })}>Save</button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {['email', 'phone', 'hours', 'address'].map((k) => <Field key={k} label={humanize(k)}>{(i) => <input id={i} className="input" value={contact[k]} onChange={(e) => setContact({ ...contact, [k]: e.target.value })} />}</Field>)}
        </div>
      </Card>
      <Card title="Footer links" className="lg:col-span-2" actions={<button type="button" className="btn-primary" onClick={saveFooter}>Save</button>}>
        <Field label="Footer config (JSON)" hint='{"columns":[{"title":"Help","links":[{"label":"FAQ","href":"/pages/faq"}]}],"copyright":"…"}'>{(i) => <textarea id={i} rows={14} className="input font-mono text-xs" value={footer} onChange={(e) => setFooter(e.target.value)} />}</Field>
      </Card>
    </div>
  );
}
