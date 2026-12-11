import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { post } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Badge, Field, Modal, PageHeader, Spinner, Tabs } from '../../components/ui';
import { assetUrl, formatDate, formatINR, humanize } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';

export default function ReturnsPage() {
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('orders:write'));
  const [status, setStatus] = useState('requested');
  const [page, setPage] = useState(1);
  const query = useApiQuery('returns', '/admin/returns', { status: status === 'all' ? undefined : status, page });
  const [deciding, setDeciding] = useState(null);

  const columns = useMemo(() => [
    { header: 'Order', cell: ({ row: { original: r } }) => <Link to={`/orders/${r.order?._id}`} className="font-mono text-xs text-brand-600 hover:underline">{r.order?.orderNumber}</Link> },
    { header: 'Customer', cell: ({ row }) => <span>{row.original.user?.name}<span className="block text-xs text-slate-400">{row.original.user?.email}</span></span> },
    { header: 'Reason', cell: ({ row: { original: r } }) => <div className="max-w-xs"><p>{humanize(r.reason)}</p>{r.comment && <p className="truncate text-xs text-slate-500">{r.comment}</p>}</div> },
    { header: 'Items', cell: ({ row }) => row.original.items.map((i) => `${i.quantity}× ${i.variantSku}`).join(', ') },
    { header: 'Refund', cell: ({ row }) => formatINR(row.original.refundAmount) },
    { header: 'Requested', cell: ({ row }) => formatDate(row.original.createdAt) },
    { header: 'Status', cell: ({ row }) => <Badge status={row.original.status} /> },
    { header: '', id: 'a', cell: ({ row: { original: r } }) => canWrite && r.status === 'requested' && <button type="button" className="btn-secondary text-xs" onClick={() => setDeciding(r)}>Review</button> },
  ], [canWrite]);

  return (
    <div>
      <PageHeader title="Returns" description="Approve to restock and refund; reject to return the order to delivered." />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={['requested', 'approved', 'received', 'refunded', 'rejected', 'all'].map((v) => ({ value: v, label: humanize(v) }))} />
      <div className="card"><DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No return requests" /></div>
      {deciding && <DecisionModal r={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function DecisionModal({ r, onClose }) {
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState(true);
  const decide = useApiMutation((decision) => post(`/admin/returns/${r._id}/decision`, { decision, note: note || undefined, refund }), { invalidate: ['returns', 'orders', 'order', 'inventory'], onSuccess: onClose });
  return (
    <Modal open title={`Return for ${r.order?.orderNumber}`} onClose={onClose} footer={(
      <>
        <button type="button" className="btn-secondary" disabled={decide.isPending} onClick={() => decide.mutate('reject')}>Reject</button>
        <button type="button" className="btn-primary" disabled={decide.isPending} onClick={() => decide.mutate('approve')}>{decide.isPending && <Spinner />}Approve</button>
      </>
    )}>
      <p className="text-sm"><b>{humanize(r.reason)}</b>{r.comment && ` — ${r.comment}`}</p>
      {r.images?.length > 0 && <div className="mt-2 flex gap-2">{r.images.map((src) => <a key={src} href={assetUrl(src)} target="_blank" rel="noreferrer"><img src={assetUrl(src)} alt="Return evidence" className="h-16 w-16 rounded object-cover" /></a>)}</div>}
      <p className="mt-2 text-sm text-slate-600">Refund amount: {formatINR(r.refundAmount)} ({humanize(r.order?.paymentMethod)})</p>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} />Initiate refund on approval</label>
      <Field label="Note to record" className="mt-3">{(i) => <textarea id={i} rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </Modal>
  );
}
