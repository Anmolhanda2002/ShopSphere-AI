import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ShoppingBag, Trash2, TrendingDown } from 'lucide-react';
import { useMoveToCart, useWishlist, useWishlistToggle } from '../../hooks/useWishlist';
import { useRegisterVisibleProducts } from '../../hooks/useShoppingContextRegistration';
import { errorMessage, formatPrice } from '../../utils/format';
import ProductImage from '../../components/product/ProductImage';
import { EmptyState, ErrorState, PageLoader, RatingPill } from '../../components/common/ui';

function WishlistItem({ item }) {
  const p = item.product;
  const { toggle } = useWishlistToggle();
  const move = useMoveToCart();
  const options = (p.variants || []).filter((v) => v.stock > 0);
  const [sku, setSku] = useState(options.length === 1 ? options[0].sku : '');
  return (
    <li className="card flex flex-col p-3">
      <Link to={`/products/${p.slug}`}><ProductImage src={p.images?.[0]?.url} alt={p.name} className="rounded-xl" /></Link>
      <p className="mt-2 text-xs font-semibold uppercase text-slate-500">{p.brandName}</p>
      <Link to={`/products/${p.slug}`} className="line-clamp-2 text-sm font-medium text-slate-900 hover:text-brand-700">{p.name}</Link>
      <RatingPill rating={p.rating?.average} count={p.rating?.count} />
      <p className="mt-1 font-semibold">{formatPrice(p.price)} {p.compareAtPrice > p.price && <span className="text-xs font-normal text-slate-400 line-through">{formatPrice(p.compareAtPrice)}</span>}</p>
      {item.priceDrop > 0 && <p className="flex items-center gap-1 text-xs font-medium text-emerald-700"><TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />Price dropped by {formatPrice(item.priceDrop)}</p>}
      <p className={`text-xs ${item.inStock ? 'text-emerald-700' : 'text-red-600'}`}>{!item.available ? 'No longer available' : item.inStock ? 'In stock' : 'Out of stock'}</p>
      <div className="mt-auto space-y-2 pt-3">
        {item.inStock && options.length > 1 && (
          <><label className="sr-only" htmlFor={`wl-${p._id}`}>Choose option</label>
            <select id={`wl-${p._id}`} className="input py-1.5 text-xs" value={sku} onChange={(e) => setSku(e.target.value)}>
              <option value="">Choose size / colour</option>
              {options.map((v) => <option key={v.sku} value={v.sku}>{[v.size, v.color].filter(Boolean).join(' · ')}</option>)}
            </select></>
        )}
        <div className="flex gap-2">
          <button type="button" className="btn-primary flex-1 px-2 py-2 text-xs" disabled={!item.inStock || move.isPending || (options.length > 1 && !sku)} onClick={() => move.mutate({ productId: p._id, variantSku: sku || undefined })}>
            <ShoppingBag className="h-4 w-4" aria-hidden="true" /> Move to cart
          </button>
          <button type="button" className="btn-secondary px-2.5 py-2" onClick={() => toggle(p._id)} aria-label={`Remove ${p.name} from wishlist`}><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
    </li>
  );
}

export default function WishlistPage() {
  const { data, isLoading, error, refetch } = useWishlist();
  useEffect(() => { document.title = 'Wishlist — ShopSphere'; }, []);
  const items = data?.items || [];
  useRegisterVisibleProducts(items.map((i) => i.product));
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={refetch} />;
  return (
    <div>
      <h2 className="mb-4 text-lg font-semibold text-slate-900">Wishlist ({items.length})</h2>
      {!items.length ? <EmptyState icon={Heart} title="Your wishlist is empty" description="Tap the heart on any product to save it here. We'll tell you when prices drop." action={<Link to="/products" className="btn-primary">Discover products</Link>} /> : (
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{items.map((i) => <WishlistItem key={i.product._id} item={i} />)}</ul>
      )}
    </div>
  );
}
