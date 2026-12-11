import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Heart, RotateCcw, ShieldCheck, ShoppingBag, Store, Truck, Zap } from 'lucide-react';
import { catalogApi } from '../services/api';
import { errorMessage, formatDate, formatPrice, imageUrl, titleCase } from '../utils/format';
import { pushRecentlyViewed } from '../utils/storage';
import { useCartMutations } from '../hooks/useCart';
import { useWishlistToggle } from '../hooks/useWishlist';
import { useRegisterFocusedProduct } from '../hooks/useShoppingContextRegistration';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/uiStore';
import VariantPicker from '../components/product/VariantPicker';
import Reviews from '../components/product/Reviews';
import ProductRail from '../components/product/ProductRail';
import RecentlyViewed from '../components/product/RecentlyViewed';
import { ErrorState, Price, QuantityStepper, RatingPill, Skeleton, EmptyState } from '../components/common/ui';

function Gallery({ images, activeUrl, name }) {
  const [idx, setIdx] = useState(0);
  const [zoom, setZoom] = useState(null);
  const list = images?.length ? images : [{ url: null, alt: name }];
  useEffect(() => {
    if (!activeUrl) return;
    const i = list.findIndex((im) => im.url === activeUrl);
    if (i >= 0) setIdx(i);
  }, [activeUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = list[idx] || list[0];
  const src = imageUrl(activeUrl && !list.some((im) => im.url === activeUrl) ? activeUrl : current.url);
  return (
    <div className="flex flex-col-reverse gap-3 md:flex-row">
      <div className="scrollbar-none flex gap-2 overflow-x-auto md:w-20 md:flex-col" role="tablist" aria-label="Product images">
        {list.map((im, i) => (
          <button key={`${im.url}-${i}`} type="button" role="tab" aria-selected={i === idx} aria-label={`Image ${i + 1}`} onClick={() => setIdx(i)} className={`h-20 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-slate-100 md:w-20 ${i === idx ? 'border-brand-600' : 'border-transparent'}`}>
            {im.url && <img src={imageUrl(im.url)} alt="" className="h-full w-full object-cover" loading="lazy" />}
          </button>
        ))}
      </div>
      <div
        className="relative flex-1 cursor-zoom-in overflow-hidden rounded-2xl bg-slate-100"
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
        onMouseLeave={() => setZoom(null)}
      >
        {src ? (
          <img src={src} alt={current.alt || name} className="aspect-[4/5] w-full object-cover transition-transform duration-150"
            style={zoom ? { transform: 'scale(2)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} />
        ) : <div className="aspect-[4/5]" />}
      </div>
    </div>
  );
}

function ShippingEstimate() {
  const [pin, setPin] = useState('');
  const [submitted, setSubmitted] = useState('');
  const { data, isFetching, error } = useQuery({ queryKey: ['ship-est', submitted], queryFn: () => catalogApi.shippingEstimate(submitted), enabled: /^\d{6}$/.test(submitted) });
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Truck className="h-4 w-4" aria-hidden="true" /> Delivery estimate</p>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); setSubmitted(pin); }}>
        <label htmlFor="pin" className="sr-only">PIN code</label>
        <input id="pin" inputMode="numeric" pattern="\d{6}" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="Enter 6-digit PIN code" className="input py-2" />
        <button type="submit" className="btn-secondary py-2" disabled={pin.length !== 6}>Check</button>
      </form>
      {isFetching && <p className="mt-2 text-xs text-slate-500">Checking…</p>}
      {error && <p className="mt-2 text-xs text-red-600">{errorMessage(error)}</p>}
      {data && (
        <ul className="mt-2 space-y-1 text-sm">
          {!data.serviceable && <li className="text-red-600">Sorry, we don't deliver to {data.postalCode} yet.</li>}
          {data.serviceable && data.methods.map((m) => (
            <li key={m.id} className="text-slate-700"><span className="font-medium">{m.label}:</span> {formatDate(m.minDate, { day: 'numeric', month: 'short' })} – {formatDate(m.maxDate, { day: 'numeric', month: 'short' })} · {m.freeAbove ? `${formatPrice(m.fee)} (free above ${formatPrice(m.freeAbove)})` : formatPrice(m.fee)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const authed = useAuthStore((s) => s.status === 'authenticated');
  const authStatus = useAuthStore((s) => s.status);
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ['product', slug], queryFn: () => catalogApi.bySlug(slug), enabled: authStatus !== 'idle' && authStatus !== 'loading' });
  const id = p?._id;
  const related = useQuery({ queryKey: ['related', id], queryFn: () => catalogApi.related(id, 12), enabled: Boolean(id) });
  const together = useQuery({ queryKey: ['together', id], queryFn: () => catalogApi.boughtTogether(id), enabled: Boolean(id) });
  const [sel, setSel] = useState(null);
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState('description');
  const { add } = useCartMutations();
  const wishlist = useWishlistToggle();
  useRegisterFocusedProduct(id);

  useEffect(() => { setSel(null); setQty(1); setTab('description'); }, [slug]);
  useEffect(() => {
    if (!p) return;
    document.title = p.seo?.title || `${p.name} — ShopSphere`;
    if (!authed) pushRecentlyViewed(String(p._id));
  }, [p, authed]);

  const v = sel?.variant;
  const specs = useMemo(() => Object.entries(p?.attributes || {}).filter(([k]) => k !== 'gender'), [p]);

  if (isLoading || authStatus === 'loading' || authStatus === 'idle') {
    return <div className="container-page grid gap-8 py-8 md:grid-cols-2"><Skeleton className="aspect-[4/5] w-full" /><div className="space-y-4"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-8 w-4/5" /><Skeleton className="h-6 w-1/2" /><Skeleton className="h-32 w-full" /></div></div>;
  }
  if (error) {
    if (error.response?.status === 404) return <div className="container-page py-16"><EmptyState title="Product not found" description="It may have been removed or the link is wrong." action={<Link to="/products" className="btn-primary">Browse products</Link>} /></div>;
    return <div className="container-page py-16"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>;
  }
  if (!p) return null;

  const needsChoice = !v;
  const outOfStock = v ? v.stock <= 0 : !p.inStock;
  const maxQty = Math.min(10, v?.stock || 1);
  const price = v?.price ?? p.price;
  const mrp = v?.compareAtPrice ?? p.compareAtPrice;
  const discount = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  const addToCart = (thenCheckout) => {
    if (!v) { toast.error('Please select a size/colour first'); return; }
    if (v.stock <= 0) { toast.error('This option is out of stock'); return; }
    if (qty > v.stock) { toast.error(`Only ${v.stock} left in stock`); return; }
    add.mutate({ productId: p._id, variantSku: v.sku, quantity: qty }, { onSuccess: () => { if (thenCheckout) navigate('/checkout'); } });
  };

  const tabs = [
    ['description', 'Description'],
    specs.length || p.material ? ['specs', 'Specifications'] : null,
    p.sizeGuide ? ['size', 'Size guide'] : null,
    ['returns', 'Shipping & returns'],
  ].filter(Boolean);

  return (
    <div className="container-page py-6">
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1 text-xs text-slate-500">
        <Link to="/" className="hover:text-slate-800">Home</Link>
        {(p.breadcrumbs || []).map((c) => (
          <span key={c._id} className="flex items-center gap-1"><ChevronRight className="h-3 w-3" aria-hidden="true" /><Link to={`/products?category=${c.slug}`} className="hover:text-slate-800">{c.name}</Link></span>
        ))}
        <ChevronRight className="h-3 w-3" aria-hidden="true" /><span className="truncate text-slate-700" aria-current="page">{p.name}</span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-2">
        <Gallery images={p.images} activeUrl={v?.image} name={p.name} />
        <div className="space-y-5">
          <div>
            <Link to={`/products?brand=${p.brand?.slug}`} className="text-sm font-semibold uppercase tracking-wide text-brand-700 hover:underline">{p.brandName}</Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{p.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              <a href="#reviews"><RatingPill rating={p.rating?.average} count={p.rating?.count} /></a>
              <span className="text-xs text-slate-500">SKU: {v?.sku || p.sku}</span>
            </div>
          </div>
          <div>
            <Price price={price} compareAtPrice={mrp} discountPercent={discount} size="lg" />
            <p className="mt-1 text-xs text-slate-500">Inclusive of all taxes</p>
          </div>
          {p.shortDescription && <p className="text-sm text-slate-600">{p.shortDescription}</p>}

          <VariantPicker variants={p.variants} value={sel} onChange={(s) => { setSel(s); setQty(1); }} idPrefix="pdp" />

          <p className={`text-sm font-medium ${outOfStock ? 'text-red-600' : v && v.stock <= 5 ? 'text-amber-700' : 'text-emerald-700'}`} aria-live="polite">
            {needsChoice ? (p.inStock ? 'In stock — select your options' : 'Out of stock') : outOfStock ? 'Out of stock in this option' : v.stock <= 5 ? `Hurry, only ${v.stock} left` : 'In stock'}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <QuantityStepper value={qty} max={maxQty} onChange={setQty} disabled={!v || outOfStock} />
            <button type="button" className="btn-primary flex-1 py-3" onClick={() => addToCart(false)} disabled={add.isPending || outOfStock}>
              <ShoppingBag className="h-4 w-4" aria-hidden="true" /> Add to cart
            </button>
            <button type="button" className="btn-accent flex-1 py-3" onClick={() => addToCart(true)} disabled={add.isPending || outOfStock}>
              <Zap className="h-4 w-4" aria-hidden="true" /> Buy now
            </button>
            <button type="button" onClick={() => wishlist.toggle(p._id)} aria-pressed={wishlist.has(p._id)} className="btn-secondary py-3" aria-label={wishlist.has(p._id) ? 'Remove from wishlist' : 'Save to wishlist'}>
              <Heart className={`h-4 w-4 ${wishlist.has(p._id) ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ShippingEstimate />
            <div className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700">
              <p className="flex items-center gap-2"><RotateCcw className="h-4 w-4 text-slate-500" aria-hidden="true" />{p.returnPolicyDays ? `${p.returnPolicyDays}-day easy returns` : 'Not returnable'}</p>
              {p.warranty && <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-slate-500" aria-hidden="true" />{p.warranty}</p>}
              {p.brand?.seller?.name && (
                <p className="flex items-start gap-2"><Store className="mt-0.5 h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>Sold by <strong>{p.brand.seller.name}</strong>{p.brand.seller.location ? `, ${p.brand.seller.location}` : ''}{p.brand.seller.rating ? ` · ${p.brand.seller.rating}★ seller` : ''}</span></p>
              )}
            </div>
          </div>
        </div>
      </div>

      <section className="mt-12" aria-label="Product information">
        <div className="scrollbar-none flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>
          ))}
        </div>
        <div className="max-w-3xl py-6 text-sm leading-relaxed text-slate-700" role="tabpanel">
          {tab === 'description' && <p className="whitespace-pre-line">{p.description || p.shortDescription || 'No description available.'}</p>}
          {tab === 'specs' && (
            <dl className="grid grid-cols-1 divide-y divide-slate-100 rounded-xl border border-slate-200 sm:grid-cols-2 sm:divide-y-0">
              {p.material && <div className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-slate-500">Material</dt><dd className="font-medium text-slate-900">{p.material}</dd></div>}
              {specs.filter(([k]) => k !== 'material').map(([k, val]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-slate-500">{titleCase(k)}</dt><dd className="text-right font-medium text-slate-900">{val}</dd></div>
              ))}
            </dl>
          )}
          {tab === 'size' && <p className="whitespace-pre-line">{p.sizeGuide} <Link to="/pages/size-guide" className="font-medium text-brand-600 hover:underline">Full size guide</Link></p>}
          {tab === 'returns' && (
            <div className="space-y-2">
              <p>{p.returnPolicyDays ? `This item can be returned within ${p.returnPolicyDays} days of delivery if it is unused and in its original packaging.` : 'This item is not eligible for return.'}</p>
              <p>Standard delivery is free above the store threshold; express delivery is available at checkout.</p>
              <p><Link to="/pages/return-policy" className="font-medium text-brand-600 hover:underline">Return policy</Link> · <Link to="/pages/shipping-policy" className="font-medium text-brand-600 hover:underline">Shipping policy</Link></p>
            </div>
          )}
        </div>
      </section>

      {together.data?.data?.length > 0 && <ProductRail title="Frequently bought together" products={together.data.data} limit={4} />}
      <Reviews productId={p._id} />
      <ProductRail title="You may also like" products={related.data} loading={related.isLoading} />
      <RecentlyViewed excludeId={String(p._id)} />
    </div>
  );
}
