import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, LayoutGrid, List, SlidersHorizontal, X } from 'lucide-react';
import { catalogApi } from '../services/api';
import { PAGE_SIZE, SORT_OPTIONS } from '../constants';
import { filtersToApiQuery, setParam } from '../utils/filters';
import { errorMessage, titleCase } from '../utils/format';
import { useCategoryIndex } from '../hooks/useCatalog';
import { useRegisterVisibleProducts } from '../hooks/useShoppingContextRegistration';
import ProductCard from '../components/product/ProductCard';
import FilterSidebar from '../components/filters/FilterSidebar';
import ActiveFilterChips from '../components/filters/ActiveFilterChips';
import { EmptyState, ErrorState, Pagination, ProductCardSkeleton } from '../components/common/ui';
import { pushRecentSearch } from '../utils/storage';

/**
 * Product listing / search results. The URL query string is the source of truth: every filter
 * control, chip, voice command and AI action writes to it, and the backend request is derived
 * from it — so shared/refreshed URLs restore exactly the same results.
 */
export default function ProductListPage() {
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const categoryIndex = useCategoryIndex();
  const apiQuery = useMemo(() => filtersToApiQuery(params), [params]);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const view = params.get('view') === 'list' ? 'list' : 'grid';
  const q = params.get('q') || '';

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['products', apiQuery],
    queryFn: () => catalogApi.list({ ...apiQuery, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const products = data?.data?.products || [];
  const facets = data?.data?.facets;
  const pagination = data?.pagination;
  const meta = data?.meta;
  useRegisterVisibleProducts(products);

  const catSlug = params.get('subcategory') || params.get('category');
  const categoryInfo = catSlug ? categoryIndex.get(catSlug) : null;
  const title = q ? `Results for “${q}”` : categoryInfo?.node?.name || (params.get('brand') ? titleCase(params.get('brand').split(',')[0]) : 'All products');

  useEffect(() => { document.title = `${title} — ShopSphere`; }, [title]);
  useEffect(() => { if (q) pushRecentSearch(q); }, [q]);
  useEffect(() => { document.body.style.overflow = drawer ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [drawer]);

  const update = (next) => { setParams(next); };
  const breadcrumbs = [];
  if (categoryInfo) {
    let cur = categoryInfo;
    const chain = [];
    while (cur) { chain.unshift(cur.node); cur = cur.parent ? categoryIndex.get(cur.parent.slug) : null; }
    breadcrumbs.push(...chain);
  }

  const sidebar = <FilterSidebar params={params} onChange={(n) => { update(n); }} facets={facets} categoryInfo={categoryInfo} />;

  return (
    <div className="container-page py-6">
      <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-slate-500">
        <Link to="/" className="hover:text-slate-800">Home</Link>
        <ChevronRight className="h-3 w-3" aria-hidden="true" />
        <Link to="/products" className="hover:text-slate-800">Products</Link>
        {breadcrumbs.map((c) => (
          <span key={c._id} className="flex items-center gap-1"><ChevronRight className="h-3 w-3" aria-hidden="true" /><Link to={`/products?category=${c.slug}`} className="hover:text-slate-800">{c.name}</Link></span>
        ))}
      </nav>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500" aria-live="polite">
            {pagination ? `${pagination.total.toLocaleString('en-IN')} product${pagination.total === 1 ? '' : 's'}` : ' '}
            {isFetching && !isLoading && <span className="ml-2 text-brand-600">Updating…</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary lg:hidden" onClick={() => setDrawer(true)}><SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters</button>
          <label htmlFor="sort" className="sr-only">Sort by</label>
          <select id="sort" value={params.get('sort') || (q ? '' : 'popularity')} onChange={(e) => update(setParam(params, 'sort', e.target.value))} className="input w-auto py-2 pr-8">
            {q && <option value="">Relevance</option>}
            {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <div className="hidden rounded-lg border border-slate-300 sm:flex" role="group" aria-label="Layout">
            <button type="button" aria-pressed={view === 'grid'} onClick={() => { const n = new URLSearchParams(params); n.delete('view'); update(n); }} className={`p-2 ${view === 'grid' ? 'bg-slate-100 text-slate-900' : 'text-slate-500'}`} aria-label="Grid view"><LayoutGrid className="h-4 w-4" /></button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => { const n = new URLSearchParams(params); n.set('view', 'list'); update(n); }} className={`p-2 ${view === 'list' ? 'bg-slate-100 text-slate-900' : 'text-slate-500'}`} aria-label="List view"><List className="h-4 w-4" /></button>
          </div>
        </div>
      </div>

      {meta?.corrections?.length > 0 && (
        <p className="mt-3 text-sm text-slate-600">Showing results for <strong>{meta.corrections.reduce((s, c) => s.replace(c.from, c.to), q)}</strong></p>
      )}
      {meta?.relaxed && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">No exact match for every word — showing products that match your filters.</p>}
      {meta?.invalidFilters?.length > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Some filters were ignored: {meta.invalidFilters.map((f) => `${f.filter}${f.value ? ` "${f.value}"` : ''} (${f.reason})`).join(', ')}</p>
      )}

      <div className="mt-4"><ActiveFilterChips params={params} onChange={update} facets={facets} categoryIndex={categoryIndex} /></div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="hidden lg:block" aria-label="Filters">{sidebar}</aside>
        <div className="min-w-0">
          {error && <ErrorState message={errorMessage(error)} onRetry={refetch} />}
          {!error && isLoading && <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />)}</div>}
          {!error && !isLoading && products.length === 0 && (
            <EmptyState title="No products match these filters" description="Try removing a filter or searching for something else."
              action={<button type="button" className="btn-primary" onClick={() => update(new URLSearchParams(q ? { q } : {}))}>Clear filters</button>} />
          )}
          {products.length > 0 && (
            <div className={`${isFetching ? 'opacity-70' : ''} transition-opacity ${view === 'list' ? 'space-y-4' : 'grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 xl:grid-cols-4'}`}>
              {products.map((p, i) => <ProductCard key={p._id} product={p} layout={view} index={i} showCompare />)}
            </div>
          )}
          <div className="mt-10">
            <Pagination page={page} totalPages={pagination?.totalPages} onChange={(p) => { update(setParam(params, 'page', p > 1 ? p : '')); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
          </div>
        </div>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Filters">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[88%] max-w-sm flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <h2 className="font-semibold">Filters</h2>
              <button type="button" onClick={() => setDrawer(false)} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Close filters"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-4">{sidebar}</div>
            <div className="border-t border-slate-100 p-4">
              <button type="button" className="btn-primary w-full" onClick={() => setDrawer(false)}>Show {pagination?.total ?? ''} results</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
