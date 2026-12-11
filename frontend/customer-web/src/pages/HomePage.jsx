import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Mic, Quote, Sparkles } from 'lucide-react';
import { contentApi, catalogApi } from '../services/api';
import { imageUrl } from '../utils/format';
import { ErrorState, SectionHeading, Skeleton, Stars } from '../components/common/ui';
import ProductRail from '../components/product/ProductRail';
import RecentlyViewed from '../components/product/RecentlyViewed';
import { NewsletterForm } from '../components/layout/Footer';
import { useUiStore } from '../store/uiStore';
import { useAuthStore } from '../store/authStore';
import { errorMessage } from '../utils/format';

const safeLink = (l) => (typeof l === 'string' && l.startsWith('/') && !l.startsWith('//') ? l : '/products');

function Hero({ banners }) {
  const [i, setI] = useState(0);
  const n = banners.length;
  useEffect(() => {
    if (n < 2) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return undefined;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n]);
  if (!n) return null;
  const b = banners[i];
  return (
    <section className="container-page pt-5" aria-roledescription="carousel" aria-label="Featured promotions">
      <div className="relative overflow-hidden rounded-3xl bg-slate-900">
        <img src={imageUrl(b.image)} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-900/40 to-transparent" />
        <div className="relative flex min-h-[260px] flex-col justify-center gap-3 p-8 sm:min-h-[380px] sm:p-14" aria-live="polite">
          <h1 className="max-w-lg text-3xl font-extrabold tracking-tight text-white sm:text-5xl">{b.title}</h1>
          {b.subtitle && <p className="max-w-md text-base text-slate-200 sm:text-lg">{b.subtitle}</p>}
          {b.ctaLabel && <Link to={safeLink(b.ctaLink)} className="btn-accent mt-2 w-fit px-6 py-3">{b.ctaLabel}</Link>}
        </div>
        {n > 1 && (
          <>
            <button type="button" onClick={() => setI((i - 1 + n) % n)} className="absolute left-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/20 p-2 text-white backdrop-blur hover:bg-white/30 sm:block" aria-label="Previous slide"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => setI((i + 1) % n)} className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/20 p-2 text-white backdrop-blur hover:bg-white/30 sm:block" aria-label="Next slide"><ChevronRight className="h-5 w-5" /></button>
            <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
              {banners.map((x, k) => <button key={x._id} type="button" onClick={() => setI(k)} aria-label={`Show slide ${k + 1}`} aria-current={k === i} className={`h-2 rounded-full transition-all ${k === i ? 'w-6 bg-white' : 'w-2 bg-white/50'}`} />)}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function BannerGrid({ banners }) {
  if (!banners?.length) return null;
  return (
    <div className={`grid gap-4 ${banners.length > 1 ? 'sm:grid-cols-2' : ''}`}>
      {banners.map((b) => (
        <Link key={b._id} to={safeLink(b.ctaLink)} className="group relative block overflow-hidden rounded-2xl bg-slate-900">
          <img src={imageUrl(b.image)} alt="" loading="lazy" className="h-48 w-full object-cover transition duration-500 group-hover:scale-105 sm:h-56" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 to-transparent" />
          <div className="absolute bottom-0 p-5">
            <h3 className="text-xl font-bold text-white">{b.title}</h3>
            {b.subtitle && <p className="text-sm text-slate-200">{b.subtitle}</p>}
            {b.ctaLabel && <span className="mt-2 inline-block text-sm font-semibold text-accent-400">{b.ctaLabel} →</span>}
          </div>
        </Link>
      ))}
    </div>
  );
}

function CategoryGrid({ title, categories }) {
  if (!categories?.length) return null;
  return (
    <section className="py-8">
      <SectionHeading title={title} action={<Link to="/categories" className="text-sm font-semibold text-brand-600 hover:underline">All categories</Link>} />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {categories.map((c) => (
          <Link key={c._id} to={`/products?category=${c.slug}`} className="group flex flex-col items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50 p-3 text-center hover:border-brand-200 hover:bg-brand-50">
            <img src={imageUrl(c.image)} alt="" loading="lazy" className="aspect-square w-full max-w-[96px] rounded-xl object-cover" />
            <span className="text-xs font-semibold text-slate-800 sm:text-sm">{c.name}</span>
            {typeof c.productCount === 'number' && <span className="-mt-1.5 text-[11px] text-slate-500">{c.productCount} items</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

function Recommended({ title }) {
  const status = useAuthStore((s) => s.status);
  const { data, isLoading } = useQuery({ queryKey: ['recommendations', status], queryFn: () => catalogApi.recommendations(12), enabled: status !== 'idle' && status !== 'loading' });
  return <ProductRail title={title} subtitle={data?.meta?.personalized ? 'Based on your activity' : 'Popular with shoppers right now'} products={data?.data} loading={isLoading} />;
}

function AssistantPromo() {
  const setChat = useUiStore((s) => s.setChatOpen);
  const setVoice = useUiStore((s) => s.setVoiceOpen);
  return (
    <section className="my-8 grid gap-4 rounded-3xl bg-gradient-to-br from-brand-600 to-brand-800 p-6 text-white sm:grid-cols-[1fr_auto] sm:items-center sm:p-10">
      <div>
        <h2 className="text-2xl font-bold">Shop by asking</h2>
        <p className="mt-1 max-w-xl text-brand-100">Say “show me black kurtas under 1500” or ask the assistant to compare two headphones — filters, cart and orders update for real.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setVoice(true)} className="btn bg-white text-brand-700 hover:bg-brand-50"><Mic className="h-4 w-4" aria-hidden="true" /> Try voice</button>
        <button type="button" onClick={() => setChat(true)} className="btn border border-white/40 text-white hover:bg-white/10"><Sparkles className="h-4 w-4" aria-hidden="true" /> Chat with AI</button>
      </div>
    </section>
  );
}

function Section({ s }) {
  switch (s.type) {
    case 'hero': return null; // rendered full-width above
    case 'featured_categories': return <CategoryGrid title={s.title} categories={s.categories} />;
    case 'product_rail': return <ProductRail title={s.title} products={s.products} viewAllLink={s.viewAllLink || s.config?.viewAllLink} />;
    case 'promo_banners': return <section className="py-6" aria-label={s.title}><BannerGrid banners={s.banners} /></section>;
    case 'recommended': return <Recommended title={s.title} />;
    case 'seasonal':
      return (
        <section className="py-8">
          <SectionHeading title={s.title} />
          <BannerGrid banners={s.banners} />
          {s.categories?.length > 0 && (
            <div className="scrollbar-none mt-4 flex gap-2 overflow-x-auto">
              {s.categories.map((c) => <Link key={c._id} to={`/products?category=${c.slug}`} className="chip shrink-0 px-4 py-2 text-sm">{c.name}</Link>)}
            </div>
          )}
        </section>
      );
    case 'offers':
      return (
        <section className="py-8">
          <BannerGrid banners={s.banners} />
          <ProductRail title={s.title} products={s.products} viewAllLink="/products?sort=discount&minDiscount=30" limit={s.config?.limit || 8} />
        </section>
      );
    case 'brands':
      if (!s.brands?.length) return null;
      return (
        <section className="py-8">
          <SectionHeading title={s.title} />
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
            {s.brands.map((b) => (
              <Link key={b._id} to={`/products?brand=${b.slug}`} className="flex aspect-[3/2] items-center justify-center rounded-xl border border-slate-200 bg-white p-3 hover:border-brand-300" aria-label={b.name}>
                {b.logo ? <img src={imageUrl(b.logo)} alt={b.name} loading="lazy" className="max-h-full max-w-full object-contain" /> : <span className="font-semibold">{b.name}</span>}
              </Link>
            ))}
          </div>
        </section>
      );
    case 'recently_viewed': return <RecentlyViewed title={s.title} />;
    case 'testimonials':
      if (!s.config?.items?.length) return null;
      return (
        <section className="py-8">
          <SectionHeading title={s.title} />
          <div className="grid gap-4 md:grid-cols-3">
            {s.config.items.map((t) => (
              <figure key={t.name} className="card p-5">
                <Quote className="h-6 w-6 text-brand-200" aria-hidden="true" />
                <blockquote className="mt-2 text-sm text-slate-700">{t.text}</blockquote>
                <figcaption className="mt-3 flex items-center justify-between text-sm font-medium text-slate-900">{t.name}{t.rating && <Stars value={t.rating} size="h-3.5 w-3.5" />}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      );
    case 'newsletter':
      return (
        <section className="my-8 flex flex-col items-start gap-4 rounded-3xl bg-slate-100 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{s.title}</h2>
            {s.config?.subtitle && <p className="mt-1 text-sm text-slate-600">{s.config.subtitle}</p>}
          </div>
          <NewsletterForm />
        </section>
      );
    default: return null;
  }
}

export default function HomePage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['home'], queryFn: contentApi.home, staleTime: 2 * 60_000 });
  useEffect(() => { document.title = data?.settings?.store?.name ? `${data.settings.store.name} — ${data.settings.store.tagline || 'Shop online'}` : 'ShopSphere AI'; }, [data]);
  if (isLoading) {
    return (
      <div className="container-page space-y-8 py-5">
        <Skeleton className="h-[260px] w-full rounded-3xl sm:h-[380px]" />
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="aspect-square" />)}</div>
      </div>
    );
  }
  if (error) return <div className="container-page py-16"><ErrorState message={errorMessage(error)} onRetry={refetch} /></div>;
  const sections = data?.sections || [];
  const hero = sections.find((s) => s.type === 'hero');
  return (
    <>
      {hero && <Hero banners={hero.banners || []} />}
      <div className="container-page">
        {sections.filter((s) => s.type !== 'hero').map((s, idx) => (
          <div key={s.id || s.key}>
            <Section s={s} />
            {idx === 1 && <AssistantPromo />}
          </div>
        ))}
      </div>
    </>
  );
}
