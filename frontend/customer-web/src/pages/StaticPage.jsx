import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { contentApi } from '../services/api';
import { errorMessage, titleCase } from '../utils/format';
import Markdown from '../components/common/Markdown';
import { EmptyState, ErrorState, PageLoader } from '../components/common/ui';

/** CMS pages (policies, FAQ, about, contact…) from GET /content/pages/:slug. */
export default function StaticPage() {
  const { slug } = useParams();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['page', slug], queryFn: () => contentApi.page(slug) });
  useEffect(() => { document.title = `${data?.seo?.title || data?.title || titleCase(slug)} — ShopSphere`; }, [data, slug]);
  if (isLoading) return <PageLoader />;
  if (error) {
    if (error.response?.status === 404) return <div className="container-page py-16"><EmptyState title="Page not found" action={<Link to="/" className="btn-primary">Go home</Link>} /></div>;
    return <div className="container-page py-16"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>;
  }
  const body = data.body || '';
  const hasHeading = /^#\s/m.test(body);
  return (
    <article className="container-page max-w-3xl py-10">
      {!hasHeading && <h1 className="mb-6 text-3xl font-bold text-slate-900">{data.title || titleCase(slug)}</h1>}
      <Markdown source={body} />
      {data.updatedAt && <p className="mt-10 text-xs text-slate-400">Last updated {new Date(data.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
    </article>
  );
}
