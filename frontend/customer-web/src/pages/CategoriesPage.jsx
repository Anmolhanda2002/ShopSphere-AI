import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '../hooks/useCatalog';
import { imageUrl, errorMessage } from '../utils/format';
import { ErrorState, Skeleton } from '../components/common/ui';

export default function CategoriesPage() {
  const { data, isLoading, error, refetch } = useCategories();
  useEffect(() => { document.title = 'All categories — ShopSphere'; }, []);
  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-slate-900">All categories</h1>
      {isLoading && <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />)}</div>}
      {error && <div className="mt-6"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>}
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {(data || []).map((c) => (
          <section key={c._id} className="card overflow-hidden">
            <Link to={`/products?category=${c.slug}`} className="flex items-center gap-4 bg-slate-50 p-4 hover:bg-brand-50">
              {c.image && <img src={imageUrl(c.image)} alt="" className="h-16 w-16 rounded-xl object-cover" loading="lazy" />}
              <div><h2 className="font-semibold text-slate-900">{c.name}</h2>{typeof c.productCount === 'number' && <p className="text-xs text-slate-500">{c.productCount} products</p>}</div>
            </Link>
            {c.children?.length > 0 && (
              <ul className="flex flex-wrap gap-2 p-4">
                {c.children.map((s) => <li key={s._id}><Link to={`/products?category=${s.slug}`} className="chip">{s.name}</Link></li>)}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
