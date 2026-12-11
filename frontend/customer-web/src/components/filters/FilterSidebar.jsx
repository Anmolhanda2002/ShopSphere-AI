import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { DISCOUNT_OPTIONS, RATING_OPTIONS } from '../../constants';
import { hasListValue, setParam, splitList, toggleListValue } from '../../utils/filters';
import { titleCase } from '../../utils/format';

function Group({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-slate-200 py-4">
      <button type="button" className="flex w-full items-center justify-between text-left text-sm font-semibold text-slate-900" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {title}<ChevronDown className={`h-4 w-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

function CheckList({ name, options, params, paramKey, onChange, renderLabel, max = 8 }) {
  const [all, setAll] = useState(false);
  const selected = splitList(params.get(paramKey));
  // Keep selected values visible even if the current facet context no longer returns them.
  const extra = selected.filter((s) => !options.some((o) => String(o.value).toLowerCase() === s.toLowerCase())).map((value) => ({ value, count: 0 }));
  const list = [...options, ...extra];
  const shown = all ? list : list.slice(0, max);
  return (
    <div className="space-y-2">
      {shown.map((o) => {
        const id = `${name}-${o.value}`.replace(/\s+/g, '-');
        const checked = hasListValue(params, paramKey, o.value);
        return (
          <label key={id} htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input id={id} type="checkbox" checked={checked} onChange={() => onChange(toggleListValue(params, paramKey, o.value))} className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span className="flex-1">{renderLabel ? renderLabel(o) : (o.label || o.value)}</span>
            {o.count > 0 && <span className="text-xs text-slate-400">{o.count}</span>}
          </label>
        );
      })}
      {list.length > max && <button type="button" className="text-xs font-semibold text-brand-600" onClick={() => setAll((a) => !a)}>{all ? 'Show less' : `Show all ${list.length}`}</button>}
    </div>
  );
}

function PriceRange({ params, onChange, bounds }) {
  const [min, setMin] = useState(params.get('minPrice') || '');
  const [max, setMax] = useState(params.get('maxPrice') || '');
  useEffect(() => { setMin(params.get('minPrice') || ''); setMax(params.get('maxPrice') || ''); }, [params]);
  const apply = (e) => {
    e.preventDefault();
    let next = setParam(params, 'minPrice', min && Number(min) >= 0 ? Math.floor(Number(min)) : '');
    next = setParam(next, 'maxPrice', max && Number(max) > 0 ? Math.ceil(Number(max)) : '');
    onChange(next);
  };
  return (
    <form onSubmit={apply} className="space-y-2">
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="pmin">Minimum price in rupees</label>
        <input id="pmin" type="number" min="0" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} placeholder={bounds?.min ? `₹${bounds.min}` : 'Min'} className="input py-2" />
        <span className="text-slate-400">–</span>
        <label className="sr-only" htmlFor="pmax">Maximum price in rupees</label>
        <input id="pmax" type="number" min="0" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} placeholder={bounds?.max ? `₹${bounds.max}` : 'Max'} className="input py-2" />
      </div>
      <button type="submit" className="btn-secondary w-full py-2">Apply price</button>
    </form>
  );
}

function RadioList({ name, options, value, onSelect }) {
  return (
    <div className="space-y-2">
      {options.map((o) => (
        <label key={o.value} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
          <input type="radio" name={name} checked={String(value) === String(o.value)} onChange={() => onSelect(o.value)} className="h-4 w-4 border-slate-300 text-brand-600 focus:ring-brand-500" />
          {o.label}
        </label>
      ))}
      {value && <button type="button" className="text-xs font-semibold text-brand-600" onClick={() => onSelect('')}>Clear</button>}
    </div>
  );
}

/**
 * Dynamic filters driven by the category's filter definitions + live facet counts returned by
 * GET /products?facets=true. Every change rewrites the URL (the single source of truth).
 */
export default function FilterSidebar({ params, onChange, facets, categoryInfo }) {
  const defs = facets?.filterDefinitions || [];
  const keys = new Set(defs.map((d) => d.key));
  const label = (key, fallback) => defs.find((d) => d.key === key)?.label || fallback;
  const children = categoryInfo?.node?.children || [];
  const siblings = !children.length && categoryInfo?.parent ? categoryInfo.parent.children : [];

  return (
    <div>
      {(children.length > 0 || siblings.length > 0) && (
        <Group title={children.length ? 'Categories' : `More in ${categoryInfo.parent.name}`}>
          <ul className="space-y-1.5">
            {(children.length ? children : siblings).map((c) => (
              <li key={c._id}>
                <Link to={`/products?category=${c.slug}`} className={`text-sm hover:text-brand-700 ${c.slug === categoryInfo?.node?.slug ? 'font-semibold text-brand-700' : 'text-slate-700'}`}>{c.name}</Link>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {keys.has('gender') && facets?.genders?.length > 0 && (
        <Group title={label('gender', 'Gender')}>
          <RadioList name="gender" value={params.get('gender') || ''} onSelect={(v) => onChange(setParam(params, 'gender', v))}
            options={facets.genders.map((g) => ({ value: g.value, label: `${titleCase(g.value)} (${g.count})` }))} />
        </Group>
      )}
      {keys.has('brand') && facets?.brands?.length > 0 && (
        <Group title={label('brand', 'Brand')}>
          <CheckList name="brand" paramKey="brand" options={facets.brands} params={params} onChange={onChange} />
        </Group>
      )}
      {keys.has('price') && (
        <Group title={label('price', 'Price')}>
          <PriceRange params={params} onChange={onChange} bounds={facets?.price} />
        </Group>
      )}
      {keys.has('size') && facets?.sizes?.length > 0 && (
        <Group title={label('size', 'Size')}>
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((s) => {
              const on = hasListValue(params, 'size', s.value);
              return <button key={s.value} type="button" aria-pressed={on} onClick={() => onChange(toggleListValue(params, 'size', s.value))} className={`min-w-[2.75rem] rounded-lg border px-2.5 py-1.5 text-xs font-medium ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-500'}`}>{s.value}</button>;
            })}
          </div>
        </Group>
      )}
      {keys.has('color') && facets?.colors?.length > 0 && (
        <Group title={label('color', 'Colour')}>
          <CheckList name="color" paramKey="color" options={facets.colors} params={params} onChange={onChange} max={10}
            renderLabel={(o) => <span className="flex items-center gap-2"><span className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: String(o.value).toLowerCase() }} aria-hidden="true" />{o.value}</span>} />
        </Group>
      )}
      {keys.has('material') && facets?.materials?.length > 0 && (
        <Group title={label('material', 'Material')} defaultOpen={false}>
          <CheckList name="material" paramKey="material" options={facets.materials} params={params} onChange={onChange} />
        </Group>
      )}
      {defs.filter((d) => d.key.startsWith('attr.')).map((d) => {
        const k = d.key.slice(5);
        const opts = facets?.attributes?.[k];
        if (!opts?.length) return null;
        return (
          <Group key={d.key} title={d.label} defaultOpen={false}>
            <CheckList name={`attr-${k}`} paramKey={`attr_${k}`} options={opts} params={params} onChange={onChange} />
          </Group>
        );
      })}
      {keys.has('rating') && (
        <Group title={label('rating', 'Customer rating')}>
          <RadioList name="rating" value={params.get('minRating') || ''} onSelect={(v) => onChange(setParam(params, 'minRating', v))}
            options={RATING_OPTIONS.map((r) => ({ value: r, label: `${r}★ & above` }))} />
        </Group>
      )}
      {keys.has('discount') && (
        <Group title={label('discount', 'Discount')} defaultOpen={false}>
          <RadioList name="discount" value={params.get('minDiscount') || ''} onSelect={(v) => onChange(setParam(params, 'minDiscount', v))}
            options={DISCOUNT_OPTIONS.map((d) => ({ value: d, label: `${d}% or more` }))} />
        </Group>
      )}
      {keys.has('availability') && (
        <Group title={label('availability', 'Availability')}>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input type="checkbox" checked={params.get('inStock') === 'true'} onChange={(e) => onChange(setParam(params, 'inStock', e.target.checked ? 'true' : ''))} className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            In stock only
          </label>
        </Group>
      )}
    </div>
  );
}
