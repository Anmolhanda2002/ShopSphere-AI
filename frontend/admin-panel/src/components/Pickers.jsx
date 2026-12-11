import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApiQuery } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { flattenTree } from '../utils/tree';

/** Chip-style multi select for a fixed option list ({ value, label }). */
export function MultiSelect({ label, options, value = [], onChange, placeholder = 'Add…' }) {
  const byId = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  return (
    <div>
      {label && <p className="label">{label}</p>}
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-300 bg-white p-1.5">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs text-brand-700">
            {byId.get(v) || v}
            <button type="button" aria-label={`Remove ${byId.get(v) || v}`} onClick={() => onChange(value.filter((x) => x !== v))}><X className="h-3 w-3" /></button>
          </span>
        ))}
        <select aria-label={label || placeholder} className="min-w-[140px] flex-1 border-0 bg-transparent text-sm focus:ring-0" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">{placeholder}</option>
          {options.filter((o) => !value.includes(o.value)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}

export function CategoryMultiSelect(props) {
  const q = useApiQuery('categories', '/admin/categories');
  const options = useMemo(() => flattenTree(q.data?.data || []).map((c) => ({ value: c._id, label: c.label })), [q.data]);
  return <MultiSelect label="Categories" {...props} options={options} />;
}

export function BrandMultiSelect(props) {
  const q = useApiQuery('brands', '/admin/brands', { limit: 200 });
  const options = useMemo(() => (q.data?.data || []).map((b) => ({ value: b._id, label: b.name })), [q.data]);
  return <MultiSelect label="Brands" {...props} options={options} />;
}

/** Product picker backed by the admin product search. value = [{ _id, name }] */
export function ProductPicker({ value = [], onChange, label = 'Products' }) {
  const [term, setTerm] = useState('');
  const q = useDebounce(term);
  const res = useApiQuery('product-search', '/admin/products', { q, limit: 8 }, { enabled: q.length >= 2 });
  return (
    <div>
      <p className="label">{label}</p>
      <div className="mb-1.5 flex flex-wrap gap-1.5">
        {value.map((p) => (
          <span key={p._id} className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs text-brand-700">
            {p.name || p._id}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter((x) => x._id !== p._id))}><X className="h-3 w-3" /></button>
          </span>
        ))}
      </div>
      <input className="input" placeholder="Search products to add…" aria-label="Search products to add" value={term} onChange={(e) => setTerm(e.target.value)} />
      {q.length >= 2 && (res.data?.data || []).length > 0 && (
        <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white text-sm shadow">
          {res.data.data.filter((p) => !value.some((v) => v._id === p._id)).map((p) => (
            <li key={p._id}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-slate-50" onClick={() => { onChange([...value, { _id: p._id, name: p.name }]); setTerm(''); }}>{p.name} <span className="font-mono text-xs text-slate-400">{p.sku}</span></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
