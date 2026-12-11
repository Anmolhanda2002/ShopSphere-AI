import { memo } from 'react';
import { Link } from 'react-router-dom';
import { Eye, GitCompare, Heart, ShoppingBag } from 'lucide-react';
import ProductImage from './ProductImage';
import { Badge, Price, RatingPill } from '../common/ui';
import { soleVariant, toCard } from '../../utils/product';
import { useWishlistToggle } from '../../hooks/useWishlist';
import { useCartMutations } from '../../hooks/useCart';
import { useUiStore } from '../../store/uiStore';
import { useShoppingContext } from '../../store/shoppingContextStore';

function ProductCard({ product, layout = 'grid', index, showCompare = false }) {
  const p = toCard(product);
  const wishlist = useWishlistToggle();
  const { add } = useCartMutations();
  const setQuickView = useUiStore((s) => s.setQuickView);
  const compareIds = useShoppingContext((s) => s.compareIds);
  const toggleCompare = useShoppingContext((s) => s.toggleCompare);
  if (!p) return null;
  const saved = wishlist.has(p.id);
  const comparing = compareIds.includes(p.id);
  const to = `/products/${p.slug}`;

  const onAdd = () => {
    const v = soleVariant(p);
    if (v) add.mutate({ productId: p.id, variantSku: v.sku, quantity: 1 });
    else setQuickView(p.slug); // variant choice (size/colour) needed
  };

  const badges = (
    <div className="absolute left-2 top-2 flex flex-col gap-1">
      {!p.inStock && <Badge tone="slate">Out of stock</Badge>}
      {p.inStock && p.discountPercent >= 20 && <Badge tone="orange">Sale</Badge>}
      {p.isBestseller && <Badge tone="amber">Bestseller</Badge>}
      {p.isNew && <Badge tone="indigo">New</Badge>}
    </div>
  );

  const actions = (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={onAdd} disabled={!p.inStock || add.isPending} className="btn-primary flex-1 px-3 py-2 text-xs" aria-label={`Add ${p.name} to cart`}>
        <ShoppingBag className="h-4 w-4" aria-hidden="true" /> {p.inStock ? 'Add to cart' : 'Sold out'}
      </button>
      <button type="button" onClick={() => setQuickView(p.slug)} className="btn-secondary px-2.5 py-2" aria-label={`Quick view ${p.name}`}><Eye className="h-4 w-4" /></button>
      {showCompare && (
        <button type="button" onClick={() => toggleCompare(p.id)} aria-pressed={comparing} className={`btn-secondary px-2.5 py-2 ${comparing ? 'border-brand-500 text-brand-700' : ''}`} aria-label={comparing ? `Remove ${p.name} from comparison` : `Add ${p.name} to comparison`}>
          <GitCompare className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const swatches = p.colors.length > 1 && (
    <div className="flex items-center gap-1" aria-label={`Available colours: ${p.colors.map((c) => c.name).join(', ')}`}>
      {p.colors.slice(0, 5).map((c) => (
        <span key={c.name} title={c.name} className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: c.hex || c.name.toLowerCase() }} />
      ))}
      {p.colors.length > 5 && <span className="text-[11px] text-slate-500">+{p.colors.length - 5}</span>}
    </div>
  );

  const heart = (
    <button type="button" onClick={() => wishlist.toggle(p.id)} aria-pressed={saved} aria-label={saved ? `Remove ${p.name} from wishlist` : `Save ${p.name} to wishlist`} className="absolute right-2 top-2 rounded-full bg-white/90 p-2 shadow-sm backdrop-blur hover:bg-white">
      <Heart className={`h-4 w-4 ${saved ? 'fill-rose-500 text-rose-500' : 'text-slate-600'}`} />
    </button>
  );

  if (layout === 'list') {
    return (
      <article className="card flex gap-4 p-3 sm:p-4" data-index={index}>
        <div className="relative w-28 shrink-0 sm:w-44">
          <Link to={to} aria-label={p.name}><ProductImage src={p.image} alt={p.imageAlt} className="rounded-xl" /></Link>
          {badges}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{p.brand}</p>
          <h3 className="line-clamp-2 font-medium text-slate-900"><Link to={to} className="hover:text-brand-700">{p.name}</Link></h3>
          <RatingPill rating={p.rating} count={p.reviewCount} />
          {p.shortDescription && <p className="line-clamp-2 hidden text-sm text-slate-500 sm:block">{p.shortDescription}</p>}
          <Price price={p.price} compareAtPrice={p.compareAtPrice} discountPercent={p.discountPercent} />
          {swatches}
          <div className="mt-auto flex items-center gap-2 pt-1">
            <div className="flex-1 sm:max-w-xs">{actions}</div>
            <button type="button" onClick={() => wishlist.toggle(p.id)} aria-pressed={saved} aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'} className="btn-secondary px-2.5 py-2"><Heart className={`h-4 w-4 ${saved ? 'fill-rose-500 text-rose-500' : ''}`} /></button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex flex-col" data-index={index}>
      <div className="relative">
        <Link to={to} aria-label={p.name} className="block overflow-hidden rounded-xl">
          <ProductImage src={p.image} alt={p.imageAlt} className="rounded-xl transition duration-300 group-hover:scale-[1.02]" />
        </Link>
        {badges}
        {heart}
      </div>
      <div className="mt-3 flex flex-1 flex-col gap-1">
        <p className="truncate text-xs font-semibold uppercase tracking-wide text-slate-500">{p.brand}</p>
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-medium text-slate-900"><Link to={to} className="hover:text-brand-700">{p.name}</Link></h3>
        <RatingPill rating={p.rating} count={p.reviewCount} />
        <Price price={p.price} compareAtPrice={p.compareAtPrice} discountPercent={p.discountPercent} />
        {swatches}
        <div className="mt-auto pt-2">{actions}</div>
      </div>
    </article>
  );
}

export default memo(ProductCard);
