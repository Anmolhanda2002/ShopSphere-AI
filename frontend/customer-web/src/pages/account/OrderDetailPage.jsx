import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, FileText, LifeBuoy } from 'lucide-react';
import { orderApi } from '../../services/api';
import { CUSTOMER_CANCELLABLE, ORDER_STATUS_LABELS, ORDER_STATUS_TONE, RETURN_REASONS } from '../../constants';
import { toast } from '../../store/uiStore';
import { useAuthStore } from '../../store/authStore';
import { errorMessage, formatDate, formatDateTime, formatPrice, titleCase } from '../../utils/format';
import { usePayment } from '../../components/checkout/usePayment';
import OrderTimeline from '../../components/common/OrderTimeline';
import ProductImage from '../../components/product/ProductImage';
import { Badge, ConfirmDialog, ErrorState, Modal, PageLoader } from '../../components/common/ui';

function ReturnForm({ order, onDone }) {
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [qty, setQty] = useState(() => Object.fromEntries(order.items.map((i) => [i.variantSku, i.quantity])));
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => {
      const items = order.items.filter((i) => qty[i.variantSku] > 0).map((i) => ({ variantSku: i.variantSku, quantity: Number(qty[i.variantSku]) }));
      return orderApi.requestReturn(order._id, { reason, ...(comment.trim() ? { comment: comment.trim() } : {}), items });
    },
    onSuccess: (r) => { toast.success(r.message || 'Return requested'); qc.invalidateQueries({ queryKey: ['account'] }); onDone(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const anySelected = Object.values(qty).some((q) => q > 0);
  return (
    <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (!reason) { toast.error('Choose a reason'); return; } m.mutate(); }}>
      <fieldset className="space-y-2">
        <legend className="label">Items to return</legend>
        {order.items.map((i) => (
          <div key={i.variantSku} className="flex items-center justify-between gap-3 text-sm">
            <span className="line-clamp-1 flex-1">{i.name} <span className="text-slate-500">({[i.size, i.color].filter(Boolean).join(', ')})</span></span>
            <label className="sr-only" htmlFor={`rq-${i.variantSku}`}>Quantity to return</label>
            <select id={`rq-${i.variantSku}`} className="input w-20 py-1" value={qty[i.variantSku]} onChange={(e) => setQty((q) => ({ ...q, [i.variantSku]: Number(e.target.value) }))}>
              {Array.from({ length: i.quantity + 1 }).map((_, n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        ))}
      </fieldset>
      <div><label htmlFor="rr" className="label">Reason</label>
        <select id="rr" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required><option value="">Select a reason</option>{RETURN_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
      </div>
      <div><label htmlFor="rc" className="label">Comments (optional)</label><textarea id="rc" className="input min-h-[80px]" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></div>
      <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onDone}>Cancel</button><button type="submit" className="btn-primary" disabled={m.isPending || !anySelected}>Request return</button></div>
    </form>
  );
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { pay, sandboxModal } = usePayment();
  const order = useQuery({ queryKey: ['account', 'order', id], queryFn: () => orderApi.get(id) });
  const tracking = useQuery({ queryKey: ['account', 'tracking', id], queryFn: () => orderApi.tracking(id) });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  useEffect(() => { document.title = `Order ${order.data?.orderNumber || ''} — ShopSphere`; }, [order.data]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ['account'] }); };
  const cancel = useMutation({
    mutationFn: () => orderApi.cancel(id, cancelReason.trim() || undefined),
    onSuccess: (r) => { toast.success(r.message || 'Order cancelled'); setCancelOpen(false); refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const openInvoice = async () => {
    const w = window.open('', '_blank');
    try {
      const html = await orderApi.invoiceHtml(id);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      if (w) w.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      w?.close();
      toast.error(errorMessage(e, 'Invoice is not available for this order yet'));
    }
  };

  if (order.isLoading) return <PageLoader />;
  if (order.error) return <ErrorState title="Order not found" message={errorMessage(order.error)} onRetry={order.refetch} />;
  const o = order.data;
  const canCancel = CUSTOMER_CANCELLABLE.includes(o.status);
  const canReturn = o.status === 'delivered' && !(o.returns || []).some((r) => ['requested', 'approved', 'received'].includes(r.status));
  const awaitingPayment = o.paymentMethod === 'online' && o.paymentStatus !== 'paid' && ['pending', 'payment_failed'].includes(o.status);

  const retryPayment = async () => {
    setPaying(true);
    try {
      const r = await pay({ orderNumber: o.orderNumber, customer: { name: user?.name, email: user?.email } });
      if (r.status === 'paid') toast.success('Payment successful'); else toast.error(r.message);
    } catch (e) { toast.error(errorMessage(e)); }
    setPaying(false);
    refresh();
  };

  return (
    <div className="space-y-5">
      <Link to="/account/orders" className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> All orders</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Order {o.orderNumber}</h2>
          <p className="text-sm text-slate-500">Placed {formatDateTime(o.createdAt)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status] || o.status}</Badge>
          <Badge tone={o.paymentStatus === 'paid' ? 'green' : o.paymentStatus === 'failed' ? 'red' : 'slate'}>Payment: {titleCase(o.paymentStatus)}</Badge>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {awaitingPayment && <button type="button" className="btn-primary" onClick={retryPayment} disabled={paying}>{paying ? 'Opening payment…' : `Pay ${formatPrice(o.pricing.total)}`}</button>}
        <button type="button" className="btn-secondary" onClick={openInvoice}><FileText className="h-4 w-4" aria-hidden="true" /> Invoice</button>
        {canCancel && <button type="button" className="btn-secondary text-red-600" onClick={() => setCancelOpen(true)}>Cancel order</button>}
        {canReturn && <button type="button" className="btn-secondary" onClick={() => setReturnOpen(true)}>Return items</button>}
        <Link to="/support" state={{ orderNumber: o.orderNumber }} className="btn-ghost"><LifeBuoy className="h-4 w-4" aria-hidden="true" /> Get help</Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <section className="card p-5">
            <h3 className="mb-3 font-semibold text-slate-900">Items</h3>
            <ul className="divide-y divide-slate-100">
              {o.items.map((it) => (
                <li key={it._id} className="flex gap-3 py-3">
                  <Link to={`/products/${it.slug}`} className="w-16 shrink-0"><ProductImage src={it.image} alt={it.name} className="rounded-lg" /></Link>
                  <div className="flex-1 text-sm">
                    <Link to={`/products/${it.slug}`} className="font-medium text-slate-900 hover:text-brand-700">{it.name}</Link>
                    <p className="text-slate-500">{[it.brandName, it.size && `Size ${it.size}`, it.color].filter(Boolean).join(' · ')}</p>
                    <p className="text-slate-500">Qty {it.quantity} × {formatPrice(it.unitPrice)}</p>
                    {o.status === 'delivered' && <Link to={`/products/${it.slug}#reviews`} className="text-xs font-medium text-brand-600 hover:underline">Rate & review</Link>}
                  </div>
                  <p className="text-sm font-semibold">{formatPrice(it.lineTotal)}</p>
                </li>
              ))}
            </ul>
          </section>
          <section className="card p-5">
            <h3 className="mb-4 font-semibold text-slate-900">Tracking</h3>
            {tracking.isLoading ? <p className="text-sm text-slate-500">Loading tracking…</p> : tracking.error ? <p className="text-sm text-red-600">{errorMessage(tracking.error)}</p> : <OrderTimeline tracking={tracking.data} />}
          </section>
          {(o.returns?.length > 0 || o.refunds?.length > 0) && (
            <section className="card p-5 text-sm">
              <h3 className="mb-3 font-semibold text-slate-900">Returns & refunds</h3>
              <ul className="space-y-2">
                {(o.returns || []).map((r) => <li key={r._id} className="flex justify-between"><span>Return — {titleCase(r.reason)} ({formatDate(r.createdAt)})</span><Badge tone={r.status === 'rejected' ? 'red' : r.status === 'refunded' || r.status === 'approved' ? 'green' : 'amber'}>{titleCase(r.status)}</Badge></li>)}
                {(o.refunds || []).map((r) => <li key={r._id} className="flex justify-between"><span>Refund {formatPrice(r.amount)} ({formatDate(r.createdAt)})</span><Badge tone={r.status === 'processed' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{titleCase(r.status)}</Badge></li>)}
              </ul>
            </section>
          )}
        </div>
        <aside className="space-y-5">
          <section className="card p-5 text-sm">
            <h3 className="mb-3 font-semibold text-slate-900">Payment summary</h3>
            <dl className="space-y-1.5">
              <div className="flex justify-between"><dt className="text-slate-600">Subtotal</dt><dd>{formatPrice(o.pricing.subtotal)}</dd></div>
              {o.pricing.discount > 0 && <div className="flex justify-between text-emerald-700"><dt>Discount{o.coupon?.code ? ` (${o.coupon.code})` : ''}</dt><dd>−{formatPrice(o.pricing.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-slate-600">Shipping ({o.shippingMethod?.label})</dt><dd>{o.pricing.shipping ? formatPrice(o.pricing.shipping) : 'Free'}</dd></div>
              {o.pricing.codFee > 0 && <div className="flex justify-between"><dt className="text-slate-600">COD fee</dt><dd>{formatPrice(o.pricing.codFee)}</dd></div>}
              <div className="flex justify-between border-t border-slate-100 pt-2 font-bold"><dt>Total</dt><dd>{formatPrice(o.pricing.total)}</dd></div>
              <p className="text-xs text-slate-500">Includes {formatPrice(o.pricing.tax)} GST · Paid via {o.paymentMethod === 'cod' ? 'Cash on Delivery' : 'online payment'}</p>
            </dl>
          </section>
          <section className="card p-5 text-sm">
            <h3 className="mb-2 font-semibold text-slate-900">Shipping address</h3>
            <p className="font-medium">{o.shippingAddress.fullName}</p>
            <p className="text-slate-600">{[o.shippingAddress.line1, o.shippingAddress.line2, o.shippingAddress.landmark].filter(Boolean).join(', ')}</p>
            <p className="text-slate-600">{o.shippingAddress.city}, {o.shippingAddress.state} {o.shippingAddress.postalCode}</p>
            <p className="text-slate-500">{o.shippingAddress.phone}</p>
          </section>
        </aside>
      </div>

      <ConfirmDialog open={cancelOpen} title="Cancel this order?" message={o.paymentStatus === 'paid' ? 'Your payment will be refunded to the original payment method.' : 'This cannot be undone.'} confirmLabel="Cancel order" cancelLabel="Keep order" danger busy={cancel.isPending} onCancel={() => setCancelOpen(false)} onConfirm={() => cancel.mutate()}>
        <label htmlFor="cr" className="label">Reason (optional)</label>
        <input id="cr" className="input" maxLength={300} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
      </ConfirmDialog>
      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title="Request a return">{returnOpen && <ReturnForm order={o} onDone={() => setReturnOpen(false)} />}</Modal>
      {sandboxModal}
    </div>
  );
}
