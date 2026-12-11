import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, FileText, IndianRupee, Truck } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { openHtml, patch, post } from '../../services/api';
import { Badge, Card, ErrorState, Field, Modal, PageHeader, Spinner, TableSkeleton } from '../../components/ui';
import { assetUrl, errorMessage, formatDate, formatINR, humanize, toDateInput, toPaise } from '../../utils/format';
import { CARRIERS, ORDER_TRANSITIONS } from '../../constants';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';

export default function OrderDetailPage() {
  const { id } = useParams();
  const perms = useAuthStore((s) => s.user?.permissions || []);
  const canWrite = perms.includes('orders:write');
  const canRefund = perms.includes('orders:refund');
  const q = useApiQuery('order', `/admin/orders/${id}`);
  const [modal, setModal] = useState(null);
  const inv = ['order', 'orders', 'dashboard', 'returns'];
  const close = () => setModal(null);
  const setStatus = useApiMutation((b) => patch(`/admin/orders/${id}/status`, b), { invalidate: inv, onSuccess: close });
  const tracking = useApiMutation((b) => post(`/admin/orders/${id}/tracking`, b), { invalidate: inv, onSuccess: close });
  const cancel = useApiMutation((b) => post(`/admin/orders/${id}/cancel`, b), { invalidate: inv, onSuccess: close });
  const refund = useApiMutation((b) => post(`/admin/orders/${id}/refund`, b), { invalidate: inv, onSuccess: close });

  if (q.isLoading) return <TableSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const o = q.data.data;
  const next = ORDER_TRANSITIONS[o.status] || [];
  const a = o.shippingAddress || {};
  const refunded = (o.refunds || []).filter((r) => r.status !== 'failed').reduce((s, r) => s + r.amount, 0);

  return (
    <div>
      <PageHeader title={`Order ${o.orderNumber}`} description={`Placed ${formatDate(o.createdAt, true)}`} actions={(
        <>
          <Link to="/orders" className="btn-secondary"><ArrowLeft className="h-4 w-4" />Orders</Link>
          <button type="button" className="btn-secondary" onClick={() => openHtml(`/admin/orders/${o._id}/invoice`).catch((e) => toast.error(errorMessage(e)))}><FileText className="h-4 w-4" />Invoice</button>
          {canWrite && <button type="button" className="btn-secondary" onClick={() => setModal('tracking')}><Truck className="h-4 w-4" />Tracking</button>}
          {canRefund && ['paid', 'partially_refunded'].includes(o.paymentStatus) && <button type="button" className="btn-secondary" onClick={() => setModal('refund')}><IndianRupee className="h-4 w-4" />Refund</button>}
          {canWrite && ['pending', 'confirmed', 'processing', 'packed', 'payment_failed'].includes(o.status) && <button type="button" className="btn-danger" onClick={() => setModal('cancel')}><Ban className="h-4 w-4" />Cancel</button>}
        </>
      )} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Items" bodyClass="p-0">
            <ul className="divide-y divide-slate-100">
              {o.items.map((i) => (
                <li key={i._id || i.variantSku} className="flex items-center gap-3 px-4 py-3">
                  <img src={assetUrl(i.image)} alt="" className="h-12 w-12 rounded object-cover ring-1 ring-slate-200" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{i.name}</p>
                    <p className="text-xs text-slate-500">{[i.size && `Size ${i.size}`, i.color].filter(Boolean).join(' · ')} · <span className="font-mono">{i.variantSku}</span></p>
                  </div>
                  <span className="text-sm text-slate-500">{i.quantity} × {formatINR(i.unitPrice)}</span>
                  <span className="w-24 text-right font-medium">{formatINR(i.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-slate-100 px-4 py-3 text-sm">
              {[['Subtotal', o.pricing.subtotal], [`Discount${o.coupon?.code ? ` (${o.coupon.code})` : ''}`, -o.pricing.discount], ['Shipping', o.pricing.shipping], ['GST included', o.pricing.tax]].map(([l, v]) => (
                <div key={l} className="flex justify-between text-slate-600"><dt>{l}</dt><dd>{formatINR(v)}</dd></div>
              ))}
              <div className="flex justify-between pt-1 text-base font-semibold"><dt>Total</dt><dd>{formatINR(o.pricing.total)}</dd></div>
              {refunded > 0 && <div className="flex justify-between text-red-600"><dt>Refunded</dt><dd>-{formatINR(refunded)}</dd></div>}
            </dl>
          </Card>

          <Card title="Status history">
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {[...o.statusHistory].reverse().map((h, i) => (
                <li key={i}>
                  <span className="absolute -left-1.5 mt-1 h-3 w-3 rounded-full border-2 border-white bg-brand-500" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-2"><Badge status={h.status} /><span className="text-xs text-slate-500">{formatDate(h.at, true)}</span></div>
                  <p className="mt-0.5 text-sm text-slate-600">{h.reason || '—'} <span className="text-xs text-slate-400">· by {h.actor?.name ? `${h.actor.name} (${humanize(h.actor.role)})` : humanize(h.actorType)}</span></p>
                </li>
              ))}
            </ol>
          </Card>

          {(o.returns?.length > 0 || o.refunds?.length > 0) && (
            <Card title="Returns & refunds">
              {o.returns?.map((r) => <p key={r._id} className="text-sm">Return <Badge status={r.status} /> · {humanize(r.reason)} · {formatINR(r.refundAmount)} {r.comment && <span className="text-slate-500">— “{r.comment}”</span>}</p>)}
              {o.refunds?.map((r) => <p key={r._id} className="mt-1 text-sm">Refund {formatINR(r.amount)} <Badge status={r.status === 'processed' ? 'approved' : r.status} /> via {humanize(r.method)} {r.providerRefundId && <span className="font-mono text-xs text-slate-400">{r.providerRefundId}</span>} {r.error && <span className="text-red-600">{r.error}</span>}</p>)}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card title="Status">
            <div className="flex flex-wrap gap-2"><Badge status={o.status} /><Badge status={o.paymentStatus} /><Badge tone="slate">{o.paymentMethod.toUpperCase()}</Badge></div>
            {canWrite && next.length > 0 && (
              <div className="mt-4">
                <p className="label">Move to</p>
                <div className="flex flex-wrap gap-2">{next.map((s) => <button key={s} type="button" className="btn-secondary text-xs" onClick={() => setModal({ status: s })}>{humanize(s)}</button>)}</div>
                {o.paymentMethod === 'online' && o.paymentStatus !== 'paid' && <p className="mt-2 text-xs text-amber-600">Online orders can only progress after payment is verified.</p>}
              </div>
            )}
          </Card>
          <Card title="Customer">
            <p className="font-medium">{o.user?.name || a.fullName}</p>
            <p className="text-sm text-slate-500">{o.user?.email || o.guestEmail}{!o.user && ' (guest)'}</p>
            {o.user?._id && <Link to={`/customers/${o.user._id}`} className="mt-1 inline-block text-sm text-brand-600 hover:underline">View customer</Link>}
          </Card>
          <Card title="Shipping">
            <address className="text-sm not-italic text-slate-700">{a.fullName}<br />{a.line1}{a.line2 && <>, {a.line2}</>}<br />{a.city}, {a.state} {a.postalCode}<br />{a.phone}</address>
            <p className="mt-2 text-sm text-slate-500">{o.shippingMethod?.label} · ETA {formatDate(o.tracking?.estimatedDelivery)}</p>
            {o.tracking?.trackingNumber && <p className="mt-1 text-sm">{o.tracking.carrier}: {o.tracking.url ? <a className="font-mono text-brand-600 hover:underline" href={o.tracking.url} target="_blank" rel="noreferrer">{o.tracking.trackingNumber}</a> : <span className="font-mono">{o.tracking.trackingNumber}</span>}</p>}
          </Card>
          {o.payment && (
            <Card title="Payment">
              <p className="text-sm">{humanize(o.payment.provider)} · <Badge status={o.payment.status === 'captured' ? 'paid' : o.payment.status} /></p>
              <p className="mt-1 break-all font-mono text-xs text-slate-500">{o.payment.providerOrderId}<br />{o.payment.providerPaymentId}</p>
              {o.payment.verifiedVia && <p className="mt-1 text-xs text-slate-500">Verified via {o.payment.verifiedVia}</p>}
            </Card>
          )}
        </div>
      </div>

      {modal?.status && <ReasonModal title={`Mark as ${humanize(modal.status)}`} required={false} loading={setStatus.isPending} onClose={close} onSubmit={(reason) => setStatus.mutate({ status: modal.status, reason: reason || undefined })} />}
      {modal === 'cancel' && <ReasonModal title="Cancel order" danger required loading={cancel.isPending} onClose={close} onSubmit={(reason) => cancel.mutate({ reason })} note={o.paymentStatus === 'paid' ? 'This order is paid — a full refund will be initiated automatically.' : 'Reserved stock will be released.'} />}
      {modal === 'tracking' && <TrackingModal order={o} loading={tracking.isPending} onClose={close} onSubmit={(b) => tracking.mutate(b)} />}
      {modal === 'refund' && <RefundModal max={o.pricing.total - refunded} loading={refund.isPending} onClose={close} onSubmit={(b) => refund.mutate(b)} />}
    </div>
  );
}

function ReasonModal({ title, onSubmit, onClose, loading, required, danger, note }) {
  const [reason, setReason] = useState('');
  return (
    <Modal open title={title} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Back</button><button type="button" className={danger ? 'btn-danger' : 'btn-primary'} disabled={loading || (required && reason.trim().length < 3)} onClick={() => onSubmit(reason.trim())}>{loading && <Spinner />}Confirm</button></>}>
      {note && <p className="mb-3 text-sm text-slate-600">{note}</p>}
      <Field label={`Reason${required ? ' *' : ' (optional)'}`} hint="Recorded in the order history">{(i) => <textarea id={i} rows={3} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Modal>
  );
}

function TrackingModal({ order, onSubmit, onClose, loading }) {
  const [v, setV] = useState({ carrier: order.tracking?.carrier || 'Delhivery', trackingNumber: order.tracking?.trackingNumber || '', estimatedDelivery: toDateInput(order.tracking?.estimatedDelivery), markShipped: ['confirmed', 'processing', 'packed'].includes(order.status) });
  return (
    <Modal open title="Tracking information" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={loading || v.trackingNumber.length < 4} onClick={() => onSubmit({ ...v, estimatedDelivery: v.estimatedDelivery || undefined })}>{loading && <Spinner />}Save</button></>}>
      <div className="space-y-3">
        <Field label="Carrier">{(i) => <input id={i} list="carriers" className="input" value={v.carrier} onChange={(e) => setV({ ...v, carrier: e.target.value })} />}</Field>
        <datalist id="carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
        <Field label="Tracking number">{(i) => <input id={i} className="input font-mono" value={v.trackingNumber} onChange={(e) => setV({ ...v, trackingNumber: e.target.value })} />}</Field>
        <Field label="Estimated delivery">{(i) => <input id={i} type="date" className="input" value={v.estimatedDelivery} onChange={(e) => setV({ ...v, estimatedDelivery: e.target.value })} />}</Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.markShipped} onChange={(e) => setV({ ...v, markShipped: e.target.checked })} />Mark order as shipped</label>
      </div>
    </Modal>
  );
}

function RefundModal({ max, onSubmit, onClose, loading }) {
  const [amount, setAmount] = useState((max / 100).toString());
  const [reason, setReason] = useState('');
  const paise = toPaise(amount);
  const invalid = !paise || paise <= 0 || paise > max || reason.trim().length < 3;
  return (
    <Modal open title="Refund via payment provider" onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-danger" disabled={loading || invalid} onClick={() => onSubmit({ amount: paise, reason: reason.trim() })}>{loading && <Spinner />}Refund {paise ? formatINR(paise) : ''}</button></>}>
      <div className="space-y-3">
        <Field label="Amount (₹)" hint={`Up to ${formatINR(max)}`}>{(i) => <input id={i} type="number" step="0.01" min="1" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label="Reason *">{(i) => <input id={i} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
