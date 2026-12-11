import { Link } from 'react-router-dom';
import ProductCard from './ProductCard';
import { ProductCardSkeleton, SectionHeading } from '../common/ui';

/** Horizontal scrolling rail on mobile, grid on desktop. */
export default function ProductRail({ title, subtitle, products, loading, viewAllLink, limit = 12 }) {
  if (!loading && !products?.length) return null;
  return (
    <section className="py-8" aria-label={title}>
      <SectionHeading title={title} subtitle={subtitle} action={viewAllLink && <Link to={viewAllLink} className="text-sm font-semibold text-brand-600 hover:underline">View all</Link>} />
      <div className="scrollbar-none -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-4 xl:grid-cols-6">
        {loading
          ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="w-44 shrink-0 sm:w-auto"><ProductCardSkeleton /></div>)
          : products.slice(0, limit).map((p, i) => (
            <div key={p._id || p.id} className="w-44 shrink-0 snap-start sm:w-auto"><ProductCard product={p} index={i} /></div>
          ))}
      </div>
    </section>
  );
}
