import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import SearchBar from '../components/layout/SearchBar';

export default function NotFoundPage() {
  useEffect(() => { document.title = 'Page not found — ShopSphere'; }, []);
  return (
    <div className="container-page flex max-w-xl flex-col items-center py-20 text-center">
      <p className="text-6xl font-extrabold text-brand-600">404</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-900">We couldn't find that page</h1>
      <p className="mt-2 text-sm text-slate-600">The link may be broken or the page may have moved. Try searching instead.</p>
      <div className="mt-6 w-full"><SearchBar /></div>
      <div className="mt-6 flex gap-3"><Link to="/" className="btn-primary">Go home</Link><Link to="/products" className="btn-secondary">Browse products</Link></div>
    </div>
  );
}
