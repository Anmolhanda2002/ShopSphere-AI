import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Clock, Search, Sparkles, Tag, TrendingUp, X } from 'lucide-react';
import { catalogApi } from '../../services/api';
import { useDebounce } from '../../hooks/useCatalog';
import { clearRecentSearches, getRecentSearches, pushRecentSearch } from '../../utils/storage';
import { formatPrice, imageUrl } from '../../utils/format';

/**
 * Search with autocomplete from GET /products/suggest (products, categories, brands, did-you-mean,
 * popular and recent searches). Keyboard: ArrowUp/Down to move, Enter to open, Escape to close.
 */
export default function SearchBar({ initial = '', onDone, autoFocus = false }) {
  const [q, setQ] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(getRecentSearches);
  const debounced = useDebounce(q.trim(), 200);
  const navigate = useNavigate();
  const wrapRef = useRef(null);
  const listId = useId();

  useEffect(() => { setQ(initial); }, [initial]);
  useEffect(() => {
    const onDoc = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const { data } = useQuery({ queryKey: ['suggest', debounced], queryFn: () => catalogApi.suggest(debounced), enabled: open, staleTime: 60_000, placeholderData: (prev) => prev });

  const go = (path, term) => {
    if (term) { pushRecentSearch(term); setRecent(getRecentSearches()); }
    setOpen(false);
    setActive(-1);
    navigate(path);
    onDone?.();
  };
  const submit = (term) => {
    const t = String(term ?? q).trim();
    if (!t) return;
    setQ(t);
    go(`/products?q=${encodeURIComponent(t)}`, t);
  };

  const items = [];
  if (debounced.length < 2) {
    recent.slice(0, 5).forEach((r) => items.push({ kind: 'recent', label: r, run: () => submit(r) }));
    (data?.popular || []).slice(0, 5).forEach((r) => items.push({ kind: 'popular', label: r, run: () => submit(r) }));
  } else if (data) {
    if (data.didYouMean) items.push({ kind: 'dym', label: data.didYouMean, run: () => submit(data.didYouMean) });
    (data.categories || []).forEach((c) => items.push({ kind: 'category', label: c.name, run: () => go(`/products?category=${c.slug}`, null) }));
    (data.brands || []).forEach((b) => items.push({ kind: 'brand', label: b.name, run: () => go(`/products?brand=${b.slug}`, null) }));
    (data.products || []).forEach((p) => items.push({ kind: 'product', label: p.name, p, run: () => go(`/products/${p.slug}`, q) }));
    (data.recent || []).forEach((r) => items.push({ kind: 'recent', label: r, run: () => submit(r) }));
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    else if (e.key === 'Escape') { setOpen(false); setActive(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0 && items[active]) items[active].run(); else submit(); }
  };

  const icon = { recent: Clock, popular: TrendingUp, dym: Sparkles, category: Tag, brand: Tag };
  const kindLabel = { recent: 'Recent', popular: 'Popular', dym: 'Did you mean', category: 'Category', brand: 'Brand' };

  return (
    <div ref={wrapRef} className="relative w-full">
      <form role="search" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label htmlFor={`${listId}-input`} className="sr-only">Search products</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          id={`${listId}-input`}
          type="search"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder='Search "running shoes under 2000"'
          autoComplete="off"
          role="combobox"
          aria-expanded={open && items.length > 0}
          aria-controls={`${listId}-list`}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
          className="w-full rounded-full border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-10 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        {q && <button type="button" onClick={() => { setQ(''); setOpen(true); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Clear search"><X className="h-4 w-4" /></button>}
      </form>
      {open && items.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          {debounced.length < 2 && recent.length > 0 && (
            <div className="flex items-center justify-between px-4 pt-3 text-xs text-slate-500">
              <span>Recent searches</span>
              <button type="button" className="hover:text-slate-700" onClick={() => { clearRecentSearches(); setRecent([]); }}>Clear</button>
            </div>
          )}
          <ul id={`${listId}-list`} role="listbox" className="max-h-[60vh] overflow-y-auto py-2">
            {items.map((it, i) => {
              const Icon = icon[it.kind];
              return (
                <li key={`${it.kind}-${it.label}-${i}`} id={`${listId}-opt-${i}`} role="option" aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); it.run(); }} onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2 text-sm ${i === active ? 'bg-brand-50' : ''}`}>
                  {it.kind === 'product' ? (
                    <>
                      <img src={imageUrl(it.p.image)} alt="" className="h-10 w-10 rounded-md bg-slate-100 object-cover" loading="lazy" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-slate-800">{it.label}</span><span className="text-xs text-slate-500">{it.p.brandName} · {formatPrice(it.p.price)}</span></span>
                    </>
                  ) : (
                    <>
                      <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span className="flex-1 truncate text-slate-800">{it.label}</span>
                      <span className="text-xs text-slate-400">{kindLabel[it.kind]}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
