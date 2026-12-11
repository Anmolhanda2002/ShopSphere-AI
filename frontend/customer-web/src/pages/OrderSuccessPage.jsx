import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { orderApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { errorMessage, formatPrice } from '../utils/format';
import { getGuestOrderToken } from '../utils/storage';
import { ORDER_STATUS_LABELS } from '../constants';
import { usePayment } from '../components/checkout/usePayment';
import { ErrorState, PageLoader } from '../components/common/ui';
import ProductImage from '../components/product/ProductImage';

/** Order confirmation. Payment state is read back from the server (never trusted from the client). */
export default function OrderSuccessPage() {
  const { orderNumber } = useParams();
  const location = useLocation();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const guestToken = getGuestOrderToken(orderNumber);
  const { pay, sandboxModal } = usePayment();
  const [retrying, setRetrying] = useState(false);
  const [payMsg, setPayMsg] = useState(location.state?.payment?.status && location.state.payment.status !== 'paid' ? location.state.payment.message : null);
  const { data: order, isLoading, error, refetch } = useQuery({
    queryKey: ['order', orderNumber, 'success'],
    queryFn: () => orderApi.get(orderNumber, guestToken),
    enabled: status !== 'idle' && status !== 'loading',
  });
  useEffect(() => { document.title = `Order ${orderNumber} — ShopSphere`; }, [orderNumber]);

  if (isLoading || status === 'idle' || status === 'loading') return <PageLoader />;
  if (error) return <div className="container-page py-16"><ErrorState title="We couldn't load this order" message={errorMessage(error)} onRetry={refetch} /></div>;

  const paid = order.paymentStatus === 'paid';
  const awaitingPayment = order.paymentMethod === 'online' && !paid && ['pending', 'payment_failed'].includes(order.status);
  const retry = async () => {
    setRetrying(true);
    try {
      const r = await pay({ orderNumber: order.orderNumber, guestToken, customer: { name: user?.name, email: user?.email || order.guestEmail } });
      setPayMsg(r.status === 'paid' ? null : r.message);
    } catch (e) { setPayMsg(errorMessage(e)); }
    setRetrying(false);
    refetch();
  };

  return (
    <div className="container-page max-w-3xl py-10">
      <div className="text-center">
        {awaitingPayment ? <AlertTriangle className="mx-auto h-14 w-14 text-amber-500" aria-hidden="true" /> : order.paymentMethod === 'cod' || paid ? <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" aria-hidden="true" /> : <Clock className="mx-auto h-14 w-14 text-slate-400" aria-hidden="true" />}
        <h1 className="mt-3 text-2xl font-bold text-slate-900">
          {awaitingPayment ? 'Payment not completed' : order.paymentMethod === 'cod' ? 'Order placed!' : paid ? 'Payment received — order confirmed!' : 'Order received'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">Order <strong>{order.orderNumber}</strong> · Status: {ORDER_STATUS_LABELS[order.status] || order.status} · Payment: {order.paymentStatus}</p>
        {payMsg && <p className="mt-3 text-sm text-red-600" role="alert">{payMsg}</p>}
        {awaitingPayment && (
          <button type="button" className="btn-primary mt-4" onClick={retry} disabled={retrying}>{retrying ? 'Opening payment…' : `Retry payment of ${formatPrice(order.pricing.total)}`}</button>
        )}
      </div>

      <div className="mt-8 rounded-2xl border border-slate-200 p-5">
        <ul className="divide-y divide-slate-100">
          {order.items.map((it) => (
            <li key={it._id} className="flex gap-3 py-3">
              <ProductImage src={it.image} alt={it.name} className="w-14 shrink-0 rounded-lg" />
              <div className="flex-1 text-sm"><p className="font-medium text-slate-900">{it.name}</p><p className="text-slate-500">{[it.size, it.color].filter(Boolean).join(' · ')} · Qty {it.quantity}</p></div>
              <p className="text-sm font-semibold">{formatPrice(it.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600">Subtotal</dt><dd>{formatPrice(order.pricing.subtotal)}</dd></div>
          {order.pricing.discount > 0 && <div className="flex justify-between text-emerald-700"><dt>Discount</dt><dd>−{formatPrice(order.pricing.discount)}</dd></div>}
          <div className="flex justify-between"><dt className="text-slate-600">Shipping</dt><dd>{order.pricing.shipping ? formatPrice(order.pricing.shipping) : 'Free'}</dd></div>
          {order.pricing.codFee > 0 && <div className="flex justify-between"><dt className="text-slate-600">COD fee</dt><dd>{formatPrice(order.pricing.codFee)}</dd></div>}
          <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{formatPrice(order.pricing.total)}</dd></div>
        </dl>
        <p className="mt-4 text-sm text-slate-600">Shipping to {order.shippingAddress.fullName}, {order.shippingAddress.city} {order.shippingAddress.postalCode}{order.tracking?.estimatedDelivery ? ` · Estimated delivery ${new Date(order.tracking.estimatedDelivery).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}</p>
      </div>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {status === 'authenticated' && order.user && <Link to={`/account/orders/${order._id}`} className="btn-primary">Track this order</Link>}
        {!order.user && <p className="w-full text-center text-sm text-slate-500">Guest order: updates are sent to {order.guestEmail}. Keep this page's link to check its status on this device.</p>}
        <Link to="/products" className="btn-secondary">Continue shopping</Link>
      </div>
      {sandboxModal}
    </div>
  );
}
