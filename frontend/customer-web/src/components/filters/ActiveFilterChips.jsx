import { X } from 'lucide-react';
import { ARRAY_FILTER_KEYS, SORT_OPTIONS } from '../../constants';
import { clearAllFilters, setParam, splitList, toggleListValue } from '../../utils/filters';
import { formatRupees, titleCase } from '../../utils/format';

/** Removable chips for every active URL filter (including ones applied by voice/AI). */
export default function ActiveFilterChips({ params, onChange, facets, categoryIndex }) {
  const chips = [];
  const brandLabel = (slug) => facets?.brands?.find((b) => b.value === slug)?.label || titleCase(slug);
  const catName = (slug) => categoryIndex?.get(slug)?.node?.name || titleCase(slug);

  if (params.get('category')) chips.push({ key: 'category', label: catName(params.get('category')), remove: () => { const n = setParam(params, 'category', ''); n.delete('subcategory'); return n; } });
  if (params.get('subcategory')) chips.push({ key: 'subcategory', label: catName(params.get('subcategory')), remove: () => setParam(params, 'subcategory', '') });
  if (params.get('gender')) chips.push({ key: 'gender', label: titleCase(params.get('gender')), remove: () => setParam(params, 'gender', '') });
  for (const k of ARRAY_FILTER_KEYS) {
    for (const v of splitList(params.get(k))) chips.push({ key: `${k}-${v}`, label: k === 'brand' ? brandLabel(v) : `${titleCase(k)}: ${v}`, remove: () => toggleListValue(params, k, v) });
  }
  for (const [k, v] of params.entries()) {
    if (!k.startsWith('attr_')) continue;
    for (const x of splitList(v)) chips.push({ key: `${k}-${x}`, label: `${titleCase(k.slice(5))}: ${x}`, remove: () => toggleListValue(params, k, x) });
  }
  const min = params.get('minPrice');
  const max = params.get('maxPrice');
  if (min || max) {
    const label = min && max ? `${formatRupees(min)} – ${formatRupees(max)}` : max ? `Under ${formatRupees(max)}` : `Above ${formatRupees(min)}`;
    chips.push({ key: 'price', label, remove: () => setParam(setParam(params, 'minPrice', ''), 'maxPrice', '') });
  }
  if (params.get('minRating')) chips.push({ key: 'rating', label: `${params.get('minRating')}★ & above`, remove: () => setParam(params, 'minRating', '') });
  if (params.get('minDiscount')) chips.push({ key: 'discount', label: `${params.get('minDiscount')}%+ off`, remove: () => setParam(params, 'minDiscount', '') });
  if (params.get('inStock') === 'true') chips.push({ key: 'stock', label: 'In stock', remove: () => setParam(params, 'inStock', '') });
  if (params.get('tag')) chips.push({ key: 'tag', label: titleCase(params.get('tag')), remove: () => setParam(params, 'tag', '') });
  const sort = params.get('sort');
  if (sort && sort !== 'popularity') chips.push({ key: 'sort', label: `Sort: ${SORT_OPTIONS.find((s) => s.value === sort)?.label || titleCase(sort)}`, remove: () => setParam(params, 'sort', '') });

  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.key} type="button" className="chip chip-active" onClick={() => onChange(c.remove())} aria-label={`Remove filter ${c.label}`}>
          {c.label}<X className="h-3 w-3" aria-hidden="true" />
        </button>
      ))}
      <button type="button" className="text-xs font-semibold text-slate-600 underline-offset-2 hover:underline" onClick={() => onChange(clearAllFilters(params))}>Clear all</button>
    </div>
  );
}
