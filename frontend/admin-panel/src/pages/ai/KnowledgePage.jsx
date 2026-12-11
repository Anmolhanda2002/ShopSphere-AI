import { useMemo, useRef, useState } from 'react';
import { Database, Eye, FilePlus2, RefreshCw, RotateCw, Search, Trash2, Upload } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { del, get, post, upload } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Badge, Card, ConfirmModal, Field, Modal, PageHeader, QueryState, Spinner, Stat, Tabs } from '../../components/ui';
import { compact, errorMessage, formatDate, formatNumber, humanize } from '../../utils/format';
import { STAFF_ROLES } from '../../constants';
import { toast } from '../../store/toastStore';

const DOC_TONE = { indexed: 'green', processing: 'blue', pending: 'amber', failed: 'red' };

export default function KnowledgePage() {
  const [tab, setTab] = useState('documents');
  return (
    <div>
      <PageHeader title="Knowledge base" description="Documents the assistant retrieves with vector search (RAG). Indexing runs in the background queue." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'documents', label: 'Documents' }, { value: 'jobs', label: 'Indexing jobs' }, { value: 'search', label: 'Test retrieval' }]} />
      {tab === 'documents' && <DocumentsTab />}
      {tab === 'jobs' && <JobsTab />}
      {tab === 'search' && <SearchTab />}
    </div>
  );
}

function DocumentsTab() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useApiQuery('knowledge', '/admin/knowledge/documents', compact({ status, page }), { refetchInterval: (q) => ((q.state.data?.data || []).some((d) => ['pending', 'processing'].includes(d.status)) ? 3000 : false) });
  const [modal, setModal] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const inv = ['knowledge', 'knowledge-jobs'];
  const reindex = useApiMutation((id) => post(`/admin/knowledge/documents/${id}/reindex`), { invalidate: inv });
  const remove = useApiMutation((id) => del(`/admin/knowledge/documents/${id}`), { invalidate: inv, onSuccess: () => setRemoving(null) });
  const sync = useApiMutation(() => post('/admin/knowledge/sync'), { invalidate: inv, success: (r) => `Synced ${r.data.sources} built-in sources (${r.data.queued} queued)` });
  const rebuild = useApiMutation(() => post('/admin/knowledge/rebuild'), { invalidate: inv, success: (r) => `Rebuild queued for ${r.data.queued} documents` });

  const columns = useMemo(() => [
    { header: 'Title', cell: ({ row: { original: d } }) => <div className="min-w-[200px]"><p className="font-medium">{d.title}</p><p className="text-xs text-slate-400">{humanize(d.sourceType)} · {d.category}{d.file?.originalName && ` · ${d.file.originalName}`}</p></div> },
    { header: 'Visibility', cell: ({ row }) => <Badge status={row.original.visibility} /> },
    { header: 'Status', cell: ({ row: { original: d } }) => <div><Badge tone={DOC_TONE[d.status]}>{humanize(d.status)}</Badge>{d.error && <p className="mt-0.5 max-w-xs truncate text-xs text-red-600" title={d.error}>{d.error}</p>}</div> },
    { header: 'Chunks', cell: ({ row }) => row.original.chunkCount },
    { header: 'Model', cell: ({ row }) => <span className="text-xs">{row.original.embeddingModel || '—'}</span> },
    { header: 'Version', cell: ({ row }) => `v${row.original.version}` },
    { header: 'Indexed', cell: ({ row }) => <span className="text-xs">{formatDate(row.original.indexedAt, true)}</span> },
    { header: '', id: 'a', cell: ({ row: { original: d } }) => (
      <div className="flex justify-end gap-1">
        <button type="button" className="btn-ghost p-1.5" aria-label={`View ${d.title}`} onClick={() => setViewing(d._id)}><Eye className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost p-1.5" aria-label={`Reindex ${d.title}`} onClick={() => reindex.mutate(d._id)}><RotateCw className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${d.title}`} onClick={() => setRemoving(d)}><Trash2 className="h-4 w-4" /></button>
      </div>
    ) },
  ], [reindex]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="input w-auto" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{Object.keys(DOC_TONE).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" disabled={sync.isPending} onClick={() => sync.mutate()}><RefreshCw className="h-4 w-4" />Sync policies & catalog</button>
          <button type="button" className="btn-secondary" disabled={rebuild.isPending} onClick={() => { if (confirm('Re-embed every document? This can take a while.')) rebuild.mutate(); }}><Database className="h-4 w-4" />Rebuild embeddings</button>
          <button type="button" className="btn-secondary" onClick={() => setModal('article')}><FilePlus2 className="h-4 w-4" />New article</button>
          <button type="button" className="btn-primary" onClick={() => setModal('upload')}><Upload className="h-4 w-4" />Upload document</button>
        </div>
      </div>
      <div className="card"><DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No knowledge documents" emptyDescription="Upload PDFs or text, or sync the built-in policy pages." /></div>
      {modal === 'upload' && <UploadModal onClose={() => setModal(null)} />}
      {modal === 'article' && <ArticleModal onClose={() => setModal(null)} />}
      {viewing && <DocumentModal id={viewing} onClose={() => setViewing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete document?" message={`"${removing?.title}" and all of its vectors will be removed from the knowledge base.`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

function UploadModal({ onClose }) {
  const file = useRef(null);
  const [v, setV] = useState({ title: '', category: 'general', visibility: 'public' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const f = file.current?.files?.[0];
    if (!f) return toast.error('Choose a PDF, TXT or MD file');
    setBusy(true);
    try {
      await upload('/admin/knowledge/documents', 'file', f, v);
      toast.success('Document queued for indexing');
      onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Modal open title="Upload knowledge document" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={busy} onClick={submit}>{busy && <Spinner />}Upload</button></>}>
      <div className="space-y-3">
        <input ref={file} type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" aria-label="Document file" className="text-sm" />
        <p className="text-xs text-slate-400">PDF, TXT or Markdown, up to 20 MB. Text is extracted, chunked and embedded in the background.</p>
        <Field label="Title" hint="Defaults to the file name">{(i) => <input id={i} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
        <Field label="Category">{(i) => <input id={i} className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} />}</Field>
        <Field label="Visibility" hint="Internal documents are never retrieved for customers">{(i) => <select id={i} className="input" value={v.visibility} onChange={(e) => setV({ ...v, visibility: e.target.value })}><option value="public">Public (customers)</option><option value="internal">Internal (staff only)</option></select>}</Field>
      </div>
    </Modal>
  );
}

function ArticleModal({ onClose }) {
  const [v, setV] = useState({ title: '', content: '', sourceType: 'article', category: 'general', visibility: 'public', allowedRoles: [] });
  const save = useApiMutation((b) => post('/admin/knowledge/documents', b), { invalidate: ['knowledge'], success: 'Article queued for indexing', onSuccess: onClose });
  return (
    <Modal open size="max-w-2xl" title="New knowledge article" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={save.isPending || v.title.length < 3 || v.content.length < 20} onClick={() => save.mutate(compact({ ...v, allowedRoles: v.visibility === 'internal' && v.allowedRoles.length ? v.allowedRoles : undefined }))}>{save.isPending && <Spinner />}Create</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" className="sm:col-span-2">{(i) => <input id={i} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
        <Field label="Type">{(i) => <select id={i} className="input" value={v.sourceType} onChange={(e) => setV({ ...v, sourceType: e.target.value })}>{['article', 'policy', 'faq', 'size_guide', 'warranty', 'support_doc'].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select>}</Field>
        <Field label="Category">{(i) => <input id={i} className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} />}</Field>
        <Field label="Visibility">{(i) => <select id={i} className="input" value={v.visibility} onChange={(e) => setV({ ...v, visibility: e.target.value })}><option value="public">Public</option><option value="internal">Internal</option></select>}</Field>
        {v.visibility === 'internal' && (
          <fieldset className="sm:col-span-2"><legend className="label">Restrict to roles (empty = all staff)</legend>
            <div className="flex flex-wrap gap-3">{STAFF_ROLES.map((r) => <label key={r} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={v.allowedRoles.includes(r)} onChange={(e) => setV({ ...v, allowedRoles: e.target.checked ? [...v.allowedRoles, r] : v.allowedRoles.filter((x) => x !== r) })} />{humanize(r)}</label>)}</div>
          </fieldset>
        )}
        <Field label="Content (Markdown; use ## headings to create self-describing chunks)" className="sm:col-span-2">{(i) => <textarea id={i} rows={14} className="input font-mono text-xs" value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

function DocumentModal({ id, onClose }) {
  const q = useApiQuery('knowledge-doc', `/admin/knowledge/documents/${id}`);
  return (
    <Modal open size="max-w-3xl" title={q.data?.data?.title || 'Document'} onClose={onClose}>
      <QueryState query={q}>
        {({ data: d }) => (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2"><Badge tone={DOC_TONE[d.status]}>{humanize(d.status)}</Badge><Badge status={d.visibility} /><Badge tone="slate">{humanize(d.sourceType)}</Badge><Badge tone="slate">{d.chunkCount} chunks · v{d.version}</Badge></div>
            {d.error && <p className="text-sm text-red-600">Last error: {d.error} (attempts: {d.attempts})</p>}
            {d.file?.originalName && <p className="text-sm text-slate-500">File: {d.file.originalName} ({formatNumber(Math.round((d.file.size || 0) / 1024))} KB)</p>}
            <h3 className="pt-2 text-sm font-semibold">Chunks{d.chunks.length >= 50 && ' (first 50)'}</h3>
            <ol className="space-y-2">
              {d.chunks.map((c) => <li key={c._id} className="rounded-lg bg-slate-50 p-3 text-xs"><p className="mb-1 font-medium text-slate-500">#{c.chunkIndex} · {c.embeddingModel} · {c.dimensions} dims</p><p className="whitespace-pre-wrap text-slate-700">{c.text}</p></li>)}
              {!d.chunks.length && <p className="text-sm text-slate-500">No chunks yet.</p>}
            </ol>
          </div>
        )}
      </QueryState>
    </Modal>
  );
}

function JobsTab() {
  const q = useApiQuery('knowledge-jobs', '/admin/knowledge/jobs', undefined, { refetchInterval: 5000 });
  const vi = useApiQuery('vector-index', '/admin/knowledge/vector-index');
  const reindex = useApiMutation((id) => post(`/admin/knowledge/documents/${id}/reindex`), { invalidate: ['knowledge-jobs', 'knowledge'], success: 'Retry queued' });
  return (
    <QueryState query={q}>
      {({ data: d }) => (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Queue mode" value={<span className="text-base">{d.queue.mode}</span>} sub={`${d.queue.waiting ?? 0} waiting · ${d.queue.active ?? 0} active`} />
            <Stat label="Indexed docs" value={formatNumber(d.documentsByStatus.indexed || 0)} />
            <Stat label="Pending / processing" value={formatNumber((d.documentsByStatus.pending || 0) + (d.documentsByStatus.processing || 0))} />
            <Stat label="Failed docs" value={formatNumber(d.documentsByStatus.failed || 0)} sub={`${d.queue.failed ?? 0} failed jobs`} />
          </div>
          <Card title="Failed documents" bodyClass="p-0">
            {d.failedDocuments.length ? (
              <ul className="divide-y divide-slate-100">{d.failedDocuments.map((f) => <li key={f._id} className="flex items-center gap-3 px-4 py-2.5 text-sm"><span className="flex-1"><b>{f.title}</b><span className="block text-xs text-red-600">{f.error} · {f.attempts} attempt(s) · {formatDate(f.updatedAt, true)}</span></span><button type="button" className="btn-secondary text-xs" onClick={() => reindex.mutate(f._id)}>Retry</button></li>)}</ul>
            ) : <p className="p-4 text-sm text-slate-500">No failed documents</p>}
          </Card>
          {d.queue.failedJobs?.length > 0 && (
            <Card title="Failed queue jobs">
              <ul className="space-y-1 text-xs">{d.queue.failedJobs.map((j) => <li key={j.id}><span className="font-mono">{j.name}</span> · {j.error} · {formatDate(j.failedAt, true)}</li>)}</ul>
            </Card>
          )}
          {vi.data?.data && (
            <Card title="Vector index">
              <p className="text-sm">Embedder: <b>{vi.data.data.embedder.provider}</b> · {vi.data.data.embedder.model} · {vi.data.data.embedder.dimensions} dimensions</p>
              <p className="mt-2 text-xs text-slate-500">Atlas Vector Search index definition (when VECTOR_DATABASE_PROVIDER=atlas):</p>
              <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(vi.data.data.atlasIndexDefinition, null, 2)}</pre>
            </Card>
          )}
        </div>
      )}
    </QueryState>
  );
}

function SearchTab() {
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (e) => {
    e.preventDefault();
    if (term.trim().length < 2) return;
    setBusy(true);
    try { setRes((await get('/admin/knowledge/search', { q: term.trim() })).data); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <div>
      <form onSubmit={run} className="mb-4 flex gap-2">
        <input className="input max-w-xl" aria-label="Test query" placeholder="e.g. How long do refunds take for COD orders?" value={term} onChange={(e) => setTerm(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <Search className="h-4 w-4" />}Retrieve</button>
      </form>
      {res && (
        <Card title={`${res.chunks.length} chunk(s) · ${res.retrievalMs} ms · ${res.embeddingModel}`}>
          {res.chunks.length ? (
            <ol className="space-y-3">
              {res.chunks.map((c, i) => <li key={i} className="rounded-lg border border-slate-200 p-3"><p className="mb-1 text-xs text-slate-500"><b>{c.title}</b> · chunk #{c.chunkIndex} · score {c.score} (vector {c.vectorScore?.toFixed?.(3)})</p><p className="whitespace-pre-wrap text-sm">{c.text}</p></li>)}
            </ol>
          ) : <p className="text-sm text-slate-500">No chunks met the similarity threshold — the assistant would say it is not sure and offer human support.</p>}
        </Card>
      )}
    </div>
  );
}
