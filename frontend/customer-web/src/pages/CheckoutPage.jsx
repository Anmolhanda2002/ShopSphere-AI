import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Check, CreditCard, Lock, MapPin, Plus, Truck } from 'lucide-react';
import { accountApi, checkoutApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/uiStore';
import { errorMessage, formatDate, formatPrice } from '../utils/format';
import { saveGuestOrderToken } from '../utils/storage';
import { CART_KEY } from '../hooks/useCart';
import AddressForm, { cleanAddress } from '../components/checkout/AddressForm';
import { usePayment } from '../components/checkout/usePayment';
import CartSummary, { CouponBox } from '../components/cart/CartSummary';
import ProductImage from '../components/product/ProductImage';
import { EmptyState, ErrorState, PageLoader, Spinner } from '../components/common/ui';

function Step({ n, title, done, children, icon: Icon }) {
  return (
    <section className="rounded-2xl border border-slate-200 p-5" aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="mb-4 flex items-center gap-2 font-semibold text-slate-900">
        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white'}`}>{done ? <Check className="h-4 w-4" aria-hidden="true" /> : n}</span>
        {Icon && <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />}{title}
      </h2>
      {children}
    </section>
  );
}

const newKey = () => `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Multi-step checkout: contact (sign in or guest) -> address -> shipping -> review & coupon ->
 * payment method -> place order -> online payment (Razorpay / test sandbox) -> confirmation.
 * Totals always come from POST /checkout/validate; the client never sends prices.
 */
export default function CheckoutPage() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const authed = status === 'authenticated';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { pay, sandboxModal } = usePayment();

  const [guestEmail, setGuestEmail] = useState('');
  const [guestAddress, setGuestAddress] = useState(null);
  const [addressId, setAddressId] = useState(null);
  const [addingAddress, setAddingAddress] = useState(false);
  const [shippingMethod, setShippingMethod] = useState('standard');
  const [paymentMethod, setPaymentMethod] = useState('online');
  const [notes, setNotes] = useState('');
  const [placing, setPlacing] = useState(false);
  const [payError, setPayError] = useState(null);
  const idemKey = useRef(newKey());
  useEffect(() => { document.title = 'Checkout — ShopSphere'; }, []);

  const addresses = useQuery({ queryKey: ['account', 'addresses'], queryFn: accountApi.addresses, enabled: authed });
  useEffect(() => {
    if (!addresses.data?.length || addressId) return;
    setAddressId((addresses.data.find((a) => a.isDefault) || addresses.data[0])._id);
  }, [addresses.data, addressId]);
  const selectedAddress = authed ? addresses.data?.find((a) => a._id === addressId) : guestAddress;
  const postalCode = selectedAddress?.postalCode;

  const validateBody = useMemo(() => ({ shippingMethod, paymentMethod, ...(postalCode ? { postalCode } : {}) }), [shippingMethod, paymentMethod, postalCode]);
  const check = useQuery({
    queryKey: ['checkout', 'validate', validateBody, status],
    queryFn: () => checkoutApi.validate(validateBody),
    enabled: status !== 'idle' && status !== 'loading',
    placeholderData: (p) => p,
  });

  const saveAddress = useMutation({
    mutationFn: (a) => accountApi.createAddress(a),
    onSuccess: (a) => { qc.invalidateQueries({ queryKey: ['account', 'addresses'] }); setAddressId(a._id); setAddingAddress(false); toast.success('Address saved'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (status === 'idle' || status === 'loading' || (check.isLoading && !check.data)) return <PageLoader label="Preparing checkout…" />;
  if (check.error) return <div className="container-page py-16"><ErrorState message={errorMessage(check.error)} onRetry={check.refetch} /></div>;
  const v = check.data;
  const cart = v.cart;
  if (!cart.items.length) return <div className="container-page py-16"><EmptyState title="Your cart is empty" description="Add something to your cart before checking out." action={<Link to="/products" className="btn-primary">Browse products</Link>} /></div>;

  const contactOk = authed || /^\S+@\S+\.\S+$/.test(guestEmail);
  const addressOk = Boolean(selectedAddress);
  const methods = v.shippingMethods || [];
  const payMethods = (v.paymentMethods || []).filter((p) => p.enabled);

  const placeOrder = async () => {
    if (!contactOk) { toast.error('Enter your email to continue as a guest'); return; }
    if (!addressOk) { toast.error('Add a shipping address'); return; }
    if (!v.valid) { toast.error(v.problems?.[0] || 'Your cart needs attention'); return; }
    setPlacing(true);
    setPayError(null);
    let order;
    let guestToken = null;
    try {
      const body = {
        shippingMethod,
        paymentMethod,
        ...(authed ? { addressId } : { address: cleanAddress(guestAddress, { withMeta: false }), guestEmail: guestEmail.trim().toLowerCase() }),
        ...(notes.trim() ? { notes: notes.trim().slice(0, 300) } : {}),
      };
      const r = await checkoutApi.createOrder(body, idemKey.current);
      order = r.data.order;
      guestToken = r.data.guestToken;
      if (guestToken) saveGuestOrderToken(order.orderNumber, guestToken);
      qc.invalidateQueries({ queryKey: CART_KEY });
    } catch (e) {
      setPlacing(false);
      const problems = e?.response?.data?.errors;
      toast.error(Array.isArray(problems) && typeof problems[0] === 'string' ? problems.join('. ') : errorMessage(e));
      check.refetch();
      return;
    }
    idemKey.current = newKey(); // the order exists now; a new attempt is a new order
    if (paymentMethod === 'cod') {
      navigate(`/order-success/${order.orderNumber}`, { replace: true });
      return;
    }
    try {
      const result = await pay({ orderNumber: order.orderNumber, guestToken, customer: { name: user?.name, email: user?.email || guestEmail } });
      navigate(`/order-success/${order.orderNumber}`, { replace: true, state: { payment: result } });
    } catch (e) {
      setPayError(errorMessage(e));
      navigate(`/order-success/${order.orderNumber}`, { replace: true, state: { payment: { status: 'failed', message: errorMessage(e) } } });
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="container-page py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">Checkout</h1>
        <p className="flex items-center gap-1 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" aria-hidden="true" /> Secure checkout</p>
      </div>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Step n={1} title="Contact" done={contactOk}>
            {authed ? (
              <p className="text-sm text-slate-700">Signed in as <strong>{user?.email}</strong></p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-slate-600"><Link to="/login" state={{ from: '/checkout' }} className="font-semibold text-brand-600 hover:underline">Sign in</Link> to use saved addresses and track orders, or continue as a guest.</p>
                <div>
                  <label htmlFor="guest-email" className="label">Email for order updates</label>
                  <input id="guest-email" type="email" autoComplete="email" className="input max-w-sm" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="you@example.com" />
                </div>
              </div>
            )}
          </Step>

          <Step n={2} title="Shipping address" done={addressOk} icon={MapPin}>
            {authed ? (
              <div className="space-y-3">
                {addresses.isLoading && <Spinner />}
                <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Saved addresses">
                  {(addresses.data || []).map((a) => (
                    <label key={a._id} className={`cursor-pointer rounded-xl border p-3 text-sm ${a._id === addressId ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 hover:border-slate-300'}`}>
                      <input type="radio" name="address" className="sr-only" checked={a._id === addressId} onChange={() => setAddressId(a._id)} />
                      <span className="flex items-center justify-between font-semibold text-slate-900">{a.fullName}<span className="text-xs font-medium text-slate-500">{a.label}{a.isDefault ? ' · Default' : ''}</span></span>
                      <span className="mt-1 block text-slate-600">{[a.line1, a.line2, a.landmark, a.city, a.state].filter(Boolean).join(', ')} — {a.postalCode}</span>
                      <span className="block text-slate-500">{a.phone}</span>
                    </label>
                  ))}
                </div>
                {addingAddress || (addresses.data && !addresses.data.length) ? (
                  <div className="rounded-xl border border-dashed border-slate-300 p-4">
                    <AddressForm idPrefix="chk-new" busy={saveAddress.isPending} onSubmit={(a) => saveAddress.mutate(a)} onCancel={addresses.data?.length ? () => setAddingAddress(false) : undefined} submitLabel="Save & use this address" />
                  </div>
                ) : (
                  <button type="button" className="btn-secondary" onClick={() => setAddingAddress(true)}><Plus className="h-4 w-4" aria-hidden="true" /> Add a new address</button>
                )}
              </div>
            ) : guestAddress ? (
              <div className="flex items-start justify-between gap-3 text-sm">
                <p className="text-slate-700"><strong>{guestAddress.fullName}</strong>, {[guestAddress.line1, guestAddress.line2, guestAddress.city, guestAddress.state].filter(Boolean).join(', ')} — {guestAddress.postalCode} · {guestAddress.phone}</p>
                <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setGuestAddress(null)}>Change</button>
              </div>
            ) : (
              <AddressForm idPrefix="chk-guest" showMeta={false} submitLabel="Use this address" onSubmit={setGuestAddress} />
            )}
          </Step>

          <Step n={3} title="Shipping method" done={addressOk} icon={Truck}>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Shipping method">
              {methods.map((m) => (
                <label key={m.id} className={`cursor-pointer rounded-xl border p-3 text-sm ${m.id === shippingMethod ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200'}`}>
                  <input type="radio" name="ship" className="sr-only" checked={m.id === shippingMethod} onChange={() => setShippingMethod(m.id)} />
                  <span className="flex justify-between font-semibold text-slate-900">{m.label}<span>{m.freeAbove && cart.totals.subtotal - cart.totals.discount >= m.freeAbove ? 'Free' : formatPrice(m.fee)}</span></span>
                  <span className="mt-1 block text-slate-600">
                    {m.estimate?.serviceable === false ? 'Not deliverable to this PIN code' : m.estimate?.minDate ? `Arrives ${formatDate(m.estimate.minDate, { day: 'numeric', month: 'short' })} – ${formatDate(m.estimate.maxDate, { day: 'numeric', month: 'short' })}` : `${m.minDays}–${m.maxDays} business days`}
                  </span>
                  {m.freeAbove && <span className="block text-xs text-slate-500">Free above {formatPrice(m.freeAbove)}</span>}
                </label>
              ))}
            </div>
          </Step>

          <Step n={4} title={`Review items (${cart.totals.itemCount})`} done>
            <ul className="divide-y divide-slate-100">
              {cart.items.map((it) => (
                <li key={it._id} className="flex gap-3 py-3">
                  <ProductImage src={it.image} alt={it.name} className="w-14 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="line-clamp-1 font-medium text-slate-900">{it.name}</p>
                    <p className="text-slate-500">{[it.size && `Size ${it.size}`, it.color].filter(Boolean).join(' · ')} · Qty {it.quantity}</p>
                    {it.issue && <p className="text-xs text-red-600">{it.issue.replace(/_/g, ' ')}</p>}
                  </div>
                  <p className="text-sm font-semibold">{formatPrice(it.lineTotal)}</p>
                </li>
              ))}
            </ul>
            <Link to="/cart" className="text-sm font-medium text-brand-600 hover:underline">Edit cart</Link>
          </Step>

          <Step n={5} title="Payment method" done={Boolean(paymentMethod)} icon={CreditCard}>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Payment method">
              {payMethods.map((p) => (
                <label key={p.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm ${p.id === paymentMethod ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200'}`}>
                  <input type="radio" name="pay" className="sr-only" checked={p.id === paymentMethod} onChange={() => setPaymentMethod(p.id)} />
                  {p.id === 'cod' ? <Banknote className="h-5 w-5 text-slate-500" aria-hidden="true" /> : <CreditCard className="h-5 w-5 text-slate-500" aria-hidden="true" />}
                  <span className="font-semibold text-slate-900">{p.label}</span>
                </label>
              ))}
            </div>
            <div className="mt-4">
              <label htmlFor="notes" className="label">Delivery notes (optional)</label>
              <input id="notes" className="input" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. call before delivery" />
            </div>
          </Step>
        </div>

        <aside className="h-fit space-y-5 rounded-2xl border border-slate-200 p-5 lg:sticky lg:top-36" aria-label="Order summary">
          <h2 className="font-semibold text-slate-900">Order summary</h2>
          <CouponBox cart={cart} />
          <CartSummary totals={cart.totals} coupon={cart.coupon} shippingLabel={methods.find((m) => m.id === shippingMethod)?.label} />
          {v.problems?.length > 0 && <ul className="space-y-1 text-sm text-red-600" role="alert">{v.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          {payError && <p className="text-sm text-red-600" role="alert">{payError}</p>}
          <button type="button" className="btn-primary w-full py-3" disabled={placing || !v.valid || !contactOk || !addressOk || check.isFetching} onClick={placeOrder}>
            {placing ? <><Spinner className="h-4 w-4 text-white" /> Processing…</> : paymentMethod === 'cod' ? `Place order · ${formatPrice(cart.totals.total)}` : `Pay ${formatPrice(cart.totals.total)}`}
          </button>
          <p className="text-center text-xs text-slate-500">Your order is only confirmed after the payment is verified by our server.</p>
        </aside>
      </div>
      {sandboxModal}
    </div>
  );
}
