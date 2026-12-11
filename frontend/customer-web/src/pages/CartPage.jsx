import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ShoppingBag, Trash2 } from 'lucide-react';
import { useCart, useCartMutations } from '../hooks/useCart';
import { useRegisterVisibleProducts } from '../hooks/useShoppingContextRegistration';
import { errorMessage, formatPrice } from '../utils/format';
import ProductImage from '../components/product/ProductImage';
import CartSummary, { CouponBox } from '../components/cart/CartSummary';
import { EmptyState, ErrorState, PageLoader, QuantityStepper } from '../components/common/ui';
import RecentlyViewed from '../components/product/RecentlyViewed';

function CartLine({ item, issue }) {
  const { update, remove } = useCartMutations();
  const colors = [...new Set((item.variants || []).map((v) => v.color).filter(Boolean))];
  const sizesForColor = (item.variants || []).filter((v) => !item.color || v.color === item.color);
  const changeVariant = (patch) => {
    const target = (item.variants || []).find((v) => (patch.color ?? item.color) === v.color && (patch.size ? v.size === patch.size : true) && v.stock > 0)
      || (item.variants || []).find((v) => (patch.color ?? item.color) === v.color);
    if (target && target.sku !== item.variantSku) update.mutate({ itemId: item._id, variantSku: target.sku });
  };
  const max = Math.min(item.maxQuantity || 10, Math.max(1, item.stock || 1));
  return (
    <li className="flex gap-4 py-5">
      <Link to={`/products/${item.slug}`} className="w-24 shrink-0 sm:w-28"><ProductImage src={item.image} alt={item.name} className="rounded-xl" /></Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase text-slate-500">{item.brandName}</p>
            <Link to={`/products/${item.slug}`} className="line-clamp-2 font-medium text-slate-900 hover:text-brand-700">{item.name}</Link>
          </div>
          <div className="text-right">
            <p className="font-semibold text-slate-900">{formatPrice(item.lineTotal)}</p>
            <p className="text-xs text-slate-500">{formatPrice(item.unitPrice)} each</p>
            {item.compareAtPrice > item.unitPrice && <p className="text-xs text-slate-400 line-through">{formatPrice(item.compareAtPrice)}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {colors.length > 1 ? (
            <><label className="sr-only" htmlFor={`c-${item._id}`}>Colour</label>
              <select id={`c-${item._id}`} className="input w-auto py-1.5 text-xs" value={item.color || ''} onChange={(e) => changeVariant({ color: e.target.value })} disabled={update.isPending}>
                {colors.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></>
          ) : item.color && <span className="text-xs text-slate-600">Colour: {item.color}</span>}
          {sizesForColor.some((v) => v.size) && sizesForColor.length > 1 ? (
            <><label className="sr-only" htmlFor={`s-${item._id}`}>Size</label>
              <select id={`s-${item._id}`} className="input w-auto py-1.5 text-xs" value={item.size || ''} onChange={(e) => changeVariant({ size: e.target.value })} disabled={update.isPending}>
                {sizesForColor.map((v) => <option key={v.sku} value={v.size} disabled={v.stock <= 0}>{v.size}{v.stock <= 0 ? ' (sold out)' : ''}</option>)}
              </select></>
          ) : item.size && <span className="text-xs text-slate-600">Size: {item.size}</span>}
        </div>
        {issue && <p className="flex items-center gap-1 text-xs font-medium text-red-600" role="alert"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{issue.message}</p>}
        {item.priceChanged && <p className="text-xs text-amber-700">Price changed since you added this item.</p>}
        <div className="mt-auto flex items-center justify-between">
          <QuantityStepper value={item.quantity} max={max} onChange={(q) => update.mutate({ itemId: item._id, quantity: q })} disabled={update.isPending || !item.available} />
          <button type="button" onClick={() => remove.mutate(item._id)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-red-600" disabled={remove.isPending}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
          </button>
        </div>
      </div>
    </li>
  );
}

export default function CartPage() {
  const { data: cart, isLoading, error, refetch } = useCart();
  const navigate = useNavigate();
  useEffect(() => { document.title = 'Your cart — ShopSphere'; }, []);
  useRegisterVisibleProducts((cart?.items || []).map((i) => ({ _id: i.productId })));
  if (isLoading || !cart && !error) return <PageLoader />;
  if (error) return <div className="container-page py-16"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>;
  if (!cart.items.length) {
    return (
      <div className="container-page py-12">
        <EmptyState icon={ShoppingBag} title="Your cart is empty" description="Browse the catalog or ask the assistant to find something for you." action={<Link to="/products" className="btn-primary">Start shopping</Link>} />
        <RecentlyViewed />
      </div>
    );
  }
  const issuesById = new Map((cart.issues || []).filter((i) => i.type !== 'price_changed').map((i) => [String(i.itemId), i]));
  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-slate-900">Shopping cart</h1>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_360px]">
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 px-4 sm:px-6" aria-label="Cart items">
          {cart.items.map((it) => <CartLine key={it._id} item={it} issue={issuesById.get(String(it._id))} />)}
        </ul>
        <aside className="h-fit space-y-5 rounded-2xl border border-slate-200 p-5 lg:sticky lg:top-36" aria-label="Order summary">
          <h2 className="font-semibold text-slate-900">Order summary</h2>
          <CouponBox cart={cart} />
          <CartSummary totals={cart.totals} coupon={cart.coupon} />
          {!cart.canCheckout && <p className="text-sm text-red-600" role="alert">Please fix the highlighted items before checkout.</p>}
          <button type="button" className="btn-primary w-full py-3" disabled={!cart.canCheckout} onClick={() => navigate('/checkout')}>Proceed to checkout</button>
          <Link to="/products" className="block text-center text-sm font-medium text-brand-600 hover:underline">Continue shopping</Link>
        </aside>
      </div>
    </div>
  );
}
