import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { GitCompare, X } from 'lucide-react';
import { Modal, PageLoader, ErrorState } from '../common/ui';
import ProductImage from './ProductImage';
import { catalogApi } from '../../services/api';
import { useShoppingContext } from '../../store/shoppingContextStore';
import { errorMessage, formatPrice, titleCase } from '../../utils/format';

/** Side-by-side comparison built from the real product records (GET /products/by-ids). */
export function ComparisonTable({ products }) {
  const attrKeys = [...new Set(products.flatMap((p) => Object.keys(p.attributes || {}).filter((k) => k !== 'gender')))];
  const rows = [
    ['Price', (p) => formatPrice(p.price)],
    ['MRP', (p) => (p.compareAtPrice ? formatPrice(p.compareAtPrice) : '—')],
    ['Discount', (p) => `${p.discountPercent || 0}%`],
    ['Rating', (p) => (p.rating?.count ? `${p.rating.average} (${p.rating.count})` : 'No ratings yet')],
    ['Brand', (p) => p.brandName],
    ['Sizes', (p) => (p.sizes?.length ? p.sizes.join(', ') : '—')],
    ['Colours', (p) => (p.colors?.length ? p.colors.join(', ') : '—')],
    ['Material', (p) => p.material || '—'],
    ['Availability', (p) => (p.inStock ? 'In stock' : 'Out of stock')],
    ...attrKeys.map((k) => [titleCase(k), (p) => p.attributes?.[k] || '—']),
  ];
  const cheapest = products.reduce((a, b) => (b.price < a.price ? b : a), products[0]);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr>
            <th scope="col" className="w-32 p-3 text-left text-xs font-semibold uppercase text-slate-500">Product</th>
            {products.map((p) => (
              <th key={p._id} scope="col" className="p-3 text-left align-top font-medium">
                <Link to={`/products/${p.slug}`} className="block w-36">
                  <ProductImage src={p.images?.[0]?.url} alt={p.name} className="mb-2 rounded-lg" aspect="aspect-square" />
                  <span className="line-clamp-2 text-slate-900 hover:text-brand-700">{p.name}</span>
                </Link>
                {p._id === cheapest._id && products.length > 1 && <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 text-xs font-medium text-emerald-700">Lowest price</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label} className="border-t border-slate-100">
              <th scope="row" className="p-3 text-left text-xs font-medium text-slate-500">{label}</th>
              {products.map((p) => <td key={p._id} className="p-3 text-slate-700">{get(p)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CompareTray() {
  const ids = useShoppingContext((s) => s.compareIds);
  const toggle = useShoppingContext((s) => s.toggleCompare);
  const clear = useShoppingContext((s) => s.clearCompare);
  const [open, setOpen] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['compare', ids], queryFn: () => catalogApi.byIds(ids), enabled: open && ids.length >= 2 });
  if (!ids.length) return null;
  return (
    <>
      <div className="fixed inset-x-0 bottom-20 z-40 mx-auto flex w-[calc(100%-2rem)] max-w-xl items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xl sm:bottom-6">
        <GitCompare className="h-5 w-5 text-brand-600" aria-hidden="true" />
        <p className="flex-1 text-sm text-slate-700">{ids.length} product{ids.length > 1 ? 's' : ''} selected to compare {ids.length < 2 && <span className="text-slate-500">(pick at least 2)</span>}</p>
        <button type="button" className="btn-primary px-3 py-2 text-xs" disabled={ids.length < 2} onClick={() => setOpen(true)}>Compare</button>
        <button type="button" className="rounded p-1 text-slate-400 hover:text-slate-600" onClick={clear} aria-label="Clear comparison"><X className="h-4 w-4" /></button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Compare products" size="max-w-4xl">
        <div className="p-4">
          {isLoading && <PageLoader />}
          {error && <ErrorState message={errorMessage(error)} onRetry={refetch} />}
          {data && <ComparisonTable products={data} />}
          {data && (
            <div className="mt-4 flex flex-wrap gap-2">
              {data.map((p) => <button key={p._id} type="button" className="chip" onClick={() => toggle(String(p._id))}>Remove {p.brandName} <X className="h-3 w-3" /></button>)}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
