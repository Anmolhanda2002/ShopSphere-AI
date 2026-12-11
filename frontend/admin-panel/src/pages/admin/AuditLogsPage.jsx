import { useMemo, useState } from 'react';
import { useApiQuery } from '../../hooks/useApi';
import { useUrlState, cleanParams } from '../../hooks/useUrlState';
import DataTable from '../../components/DataTable';
import { Badge, Modal, PageHeader } from '../../components/ui';
import { formatDate, humanize } from '../../utils/format';

/** Action prefixes recorded by the backend (adminController audit.record calls). */
const ACTION_PREFIXES = ['product', 'category', 'brand', 'order', 'return', 'inventory', 'customer', 'coupon', 'promotion', 'notification', 'content', 'review', 'role', 'staff', 'ai', 'knowledge'];

export default function AuditLogsPage() {
  const [f, setF] = useUrlState({ page: '1', action: '', actor: '' });
  const query = useApiQuery('audit-logs', '/admin/audit-logs', cleanParams({ ...f, limit: 50 }));
  const [viewing, setViewing] = useState(null);
  const columns = useMemo(() => [
    { header: 'Time', cell: ({ row }) => <span className="whitespace-nowrap text-xs">{formatDate(row.original.createdAt, true)}</span> },
    { header: 'Actor', cell: ({ row: { original: l } }) => (
      <div>
        <button type="button" className="text-left text-sm hover:text-brand-700" title="Filter by this actor" onClick={(e) => { e.stopPropagation(); if (l.actor) setF({ actor: l.actor }); }}>{l.actorEmail || 'System'}</button>
        <p className="text-xs text-slate-400">{humanize(l.actorRole)}</p>
      </div>
    ) },
    { header: 'Action', cell: ({ row }) => <Badge tone="indigo">{row.original.action}</Badge> },
    { header: 'Entity', cell: ({ row: { original: l } }) => <span className="text-xs">{l.entityType || '—'}{l.entityId && <span className="block font-mono text-slate-400">{l.entityId}</span>}</span> },
    { header: 'Summary', cell: ({ row }) => <span className="block max-w-sm truncate text-sm text-slate-600">{row.original.summary || '—'}</span> },
    { header: 'IP', cell: ({ row }) => <span className="font-mono text-xs text-slate-500">{row.original.ip || '—'}</span> },
  ], [setF]);
  return (
    <div>
      <PageHeader title="Audit logs" description="Every administrative change, with actor, time and request id. Read-only." />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <select className="input w-auto" aria-label="Action" value={f.action} onChange={(e) => setF({ action: e.target.value })}>
            <option value="">All actions</option>
            {ACTION_PREFIXES.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
          </select>
          {f.actor && <button type="button" className="btn-secondary text-xs" onClick={() => setF({ actor: '' })}>Clear actor filter</button>}
        </div>
        <DataTable columns={columns} query={query} onPage={(page) => setF({ page }, { resetPage: false })} onRowClick={setViewing} emptyTitle="No audit entries" />
      </div>
      {viewing && (
        <Modal open title={viewing.action} onClose={() => setViewing(null)}>
          <dl className="space-y-1 text-sm">
            {[['When', formatDate(viewing.createdAt, true)], ['Actor', `${viewing.actorEmail || 'System'} (${humanize(viewing.actorRole)})`], ['Entity', `${viewing.entityType || '—'} ${viewing.entityId || ''}`], ['Summary', viewing.summary || '—'], ['IP', viewing.ip || '—'], ['Request id', viewing.requestId || '—']].map(([k, v]) => (
              <div key={k} className="flex gap-3"><dt className="w-24 shrink-0 text-slate-500">{k}</dt><dd className="break-all">{v}</dd></div>
            ))}
          </dl>
          {viewing.changes && <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(viewing.changes, null, 2)}</pre>}
        </Modal>
      )}
    </div>
  );
}
