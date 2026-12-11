import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { patch, post } from '../../services/api';
import { Badge, Card, ConfirmModal, EmptyState, ErrorState, PageHeader, Spinner, Stat, TableSkeleton } from '../../components/ui';
import { formatDate, formatINR } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';

export default function CustomerDetailPage() {
  const { id } = useParams();
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('customers:write'));
  const q = useApiQuery('customer', `/admin/customers/${id}`);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const addNote = useApiMutation((text) => post(`/admin/customers/${id}/notes`, { text }), { invalidate: ['customer'], onSuccess: () => setNote('') });
  const setStatus = useApiMutation((status) => patch(`/admin/customers/${id}/status`, { status }), { invalidate: ['customer', 'customers'], onSuccess: () => setConfirm(false) });

  if (q.isLoading) return <TableSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const c = q.data.data;
  const blocked = c.status === 'blocked';
  return (
    <div>
      <PageHeader title={c.name} description={`${c.email}${c.phone ? ` · ${c.phone}` : ''} · joined ${formatDate(c.createdAt)}`} actions={(
        <>
          <Link to="/customers" className="btn-secondary"><ArrowLeft className="h-4 w-4" />Customers</Link>
          {canWrite && c.role === 'customer' && <button type="button" className={blocked ? 'btn-primary' : 'btn-danger'} onClick={() => setConfirm(true)}>{blocked ? 'Unblock' : 'Block account'}</button>}
        </>
      )} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Status" value={<Badge status={c.status} />} sub={c.emailVerified ? 'Email verified' : 'Email not verified'} />
        <Stat label="Lifetime paid" value={formatINR(c.lifetimePaid)} sub={`${c.paidOrders} paid orders`} />
        <Stat label="Orders" value={c.orderCount} />
        <Stat label="Last login" value={<span className="text-base">{formatDate(c.lastLoginAt, true)}</span>} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Order history" className="lg:col-span-2" bodyClass="p-0">
          {c.orders.length ? (
            <ul className="divide-y divide-slate-100">
              {c.orders.map((o) => (
                <li key={o._id}><Link to={`/orders/${o._id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <span className="font-mono text-xs">{o.orderNumber}</span><span className="flex-1 text-sm text-slate-500">{formatDate(o.createdAt)}</span>
                  <Badge status={o.paymentStatus} /><Badge status={o.status} /><span className="w-24 text-right text-sm font-medium">{formatINR(o.pricing?.total)}</span>
                </Link></li>
              ))}
            </ul>
          ) : <EmptyState title="No orders yet" />}
        </Card>
        <div className="space-y-5">
          <Card title="Addresses">
            {c.addresses.length ? c.addresses.map((a) => <p key={a._id} className="text-sm">{a.label}: {a.city}, {a.state} {a.postalCode}</p>) : <p className="text-sm text-slate-500">No saved addresses</p>}
            <p className="mt-2 text-xs text-slate-400">Full addresses are only shown on orders.</p>
          </Card>
          <Card title="Support history">
            {c.conversations.length || c.tickets.length ? (
              <ul className="space-y-1 text-sm">
                {c.conversations.map((s) => <li key={s._id}><Link to={`/support/${s._id}`} className="text-brand-600 hover:underline">{s.subject}</Link> <Badge status={s.status} /></li>)}
                {c.tickets.map((t) => <li key={t._id} className="text-slate-600">{t.ticketNumber} · {t.subject} <Badge status={t.status} /></li>)}
              </ul>
            ) : <p className="text-sm text-slate-500">No support conversations</p>}
          </Card>
          <Card title="Staff notes">
            <ul className="mb-3 max-h-60 space-y-2 overflow-y-auto">
              {(c.staffNotes || []).slice().reverse().map((n, i) => <li key={i} className="rounded-lg bg-slate-50 p-2 text-sm">{n.text}<span className="block text-xs text-slate-400">{n.by?.name || 'Staff'} · {formatDate(n.at, true)}</span></li>)}
              {!c.staffNotes?.length && <li className="text-sm text-slate-500">No notes yet</li>}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(note.trim()); }} className="flex gap-2">
              <input className="input" aria-label="New note" placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} />
              <button type="submit" className="btn-primary" disabled={addNote.isPending || !note.trim()}>{addNote.isPending ? <Spinner /> : 'Add'}</button>
            </form>
          </Card>
        </div>
      </div>
      <ConfirmModal open={confirm} title={blocked ? 'Unblock customer?' : 'Block customer?'} message={blocked ? 'The customer will be able to sign in again.' : 'The customer will be signed out of all devices and unable to sign in.'} danger={!blocked} confirmLabel={blocked ? 'Unblock' : 'Block'} loading={setStatus.isPending} onConfirm={() => setStatus.mutate(blocked ? 'active' : 'blocked')} onClose={() => setConfirm(false)} />
    </div>
  );
}
