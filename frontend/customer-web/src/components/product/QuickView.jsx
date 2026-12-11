import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { Modal, PageLoader, ErrorState, Price, RatingPill, QuantityStepper } from '../common/ui';
import ProductImage from './ProductImage';
import VariantPicker from './VariantPicker';
import { catalogApi } from '../../services/api';
import { useUiStore } from '../../store/uiStore';
import { useCartMutations } from '../../hooks/useCart';
import { errorMessage } from '../../utils/format';

export default function QuickView() {
  const slug = useUiStore((s) => s.quickViewSlug);
  const close = useUiStore((s) => s.setQuickView);
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ['product', slug], queryFn: () => catalogApi.bySlug(slug), enabled: Boolean(slug) });
  const [sel, setSel] = useState(null);
  const [qty, setQty] = useState(1);
  const { add } = useCartMutations();
  useEffect(() => { setSel(null); setQty(1); }, [slug]);

  const v = sel?.variant;
  const maxQty = Math.min(10, v?.stock || 1);
  return (
    <Modal open={Boolean(slug)} onClose={() => close(null)} title="Quick view" size="max-w-3xl">
      {isLoading && <PageLoader />}
      {error && <div className="p-5"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>}
      {p && (
        <div className="grid gap-6 p-5 sm:grid-cols-2">
          <ProductImage src={v?.image || p.images?.[0]?.url} alt={p.images?.[0]?.alt || p.name} className="rounded-xl" eager />
          <div className="space-y-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{p.brandName}</p>
              <h3 className="mt-1 text-lg font-semibold text-slate-900">{p.name}</h3>
              <div className="mt-2"><RatingPill rating={p.rating?.average} count={p.rating?.count} /></div>
            </div>
            <Price price={v?.price ?? p.price} compareAtPrice={v?.compareAtPrice ?? p.compareAtPrice} discountPercent={v ? Math.round(((v.compareAtPrice - v.price) / (v.compareAtPrice || v.price)) * 100) || 0 : p.discountPercent} />
            <VariantPicker variants={p.variants} value={sel} onChange={setSel} idPrefix="qv" />
            {v && <p className={`text-sm ${v.stock > 0 ? (v.stock <= 5 ? 'text-amber-700' : 'text-emerald-700') : 'text-red-600'}`}>{v.stock > 0 ? (v.stock <= 5 ? `Only ${v.stock} left` : 'In stock') : 'Out of stock'}</p>}
            <div className="flex items-center gap-3">
              <QuantityStepper value={qty} max={maxQty} onChange={setQty} disabled={!v || v.stock === 0} />
              <button type="button" className="btn-primary flex-1" disabled={!v || v.stock === 0 || add.isPending}
                onClick={() => add.mutate({ productId: p._id, variantSku: v.sku, quantity: qty }, { onSuccess: () => close(null) })}>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" /> {v ? 'Add to cart' : 'Select options'}
              </button>
            </div>
            <Link to={`/products/${p.slug}`} onClick={() => close(null)} className="inline-block text-sm font-medium text-brand-600 hover:underline">View full details</Link>
          </div>
        </div>
      )}
    </Modal>
  );
}
