import { useEffect, useMemo } from 'react';

/** Finds the variant matching the selected colour/size among active variants. */
export function matchVariant(variants, { color, size }) {
  return variants.find((v) => (!v.color || v.color === color) && (!v.size || v.size === size)) || null;
}

/**
 * Colour + size selector over real product variants. Options that do not exist or are out of stock
 * for the current selection are disabled. Calls onChange({ color, size, variant }).
 */
export default function VariantPicker({ variants: all, value, onChange, idPrefix = 'vp' }) {
  const variants = useMemo(() => (all || []).filter((v) => v.isActive !== false), [all]);
  const colors = useMemo(() => {
    const m = new Map();
    variants.forEach((v) => { if (v.color && !m.has(v.color)) m.set(v.color, v.colorHex); });
    return [...m.entries()].map(([name, hex]) => ({ name, hex }));
  }, [variants]);
  const sizes = useMemo(() => [...new Set(variants.map((v) => v.size).filter(Boolean))], [variants]);

  // Default selection: first in-stock variant.
  useEffect(() => {
    if (value?.variant || !variants.length) return;
    const first = variants.find((v) => v.stock > 0) || variants[0];
    onChange({ color: first.color, size: sizes.length > 1 ? undefined : first.size, variant: sizes.length > 1 ? null : first });
  }, [variants]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (patch) => {
    const next = { color: value?.color, size: value?.size, ...patch };
    if (patch.color && next.size && !variants.some((v) => v.color === patch.color && v.size === next.size)) next.size = undefined;
    const needSize = sizes.length > 0;
    const needColor = colors.length > 0;
    const variant = (!needSize || next.size) && (!needColor || next.color) ? matchVariant(variants, next) : null;
    onChange({ ...next, variant });
  };

  const sizeStock = (s) => {
    const v = variants.filter((x) => x.size === s && (!value?.color || !x.color || x.color === value.color));
    return { exists: v.length > 0, stock: v.reduce((a, b) => a + (b.stock || 0), 0) };
  };

  return (
    <div className="space-y-4">
      {colors.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-800">Colour: <span className="font-normal text-slate-600">{value?.color || 'Select'}</span></legend>
          <div className="flex flex-wrap gap-2">
            {colors.map((c) => {
              const inStock = variants.some((v) => v.color === c.name && v.stock > 0);
              const active = value?.color === c.name;
              return (
                <button key={c.name} id={`${idPrefix}-color-${c.name}`} type="button" onClick={() => select({ color: c.name })} aria-pressed={active}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${active ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600' : 'border-slate-300 hover:border-slate-400'} ${inStock ? '' : 'opacity-50'}`}>
                  <span className="h-4 w-4 rounded-full border border-slate-300" style={{ backgroundColor: c.hex || c.name.toLowerCase() }} aria-hidden="true" />
                  {c.name}{!inStock && <span className="sr-only"> (out of stock)</span>}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {sizes.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-800">Size: <span className="font-normal text-slate-600">{value?.size || 'Select a size'}</span></legend>
          <div className="flex flex-wrap gap-2">
            {sizes.map((s) => {
              const { exists, stock } = sizeStock(s);
              const active = value?.size === s;
              return (
                <button key={s} type="button" disabled={!exists || stock === 0} onClick={() => select({ size: s })} aria-pressed={active}
                  className={`min-w-[3rem] rounded-lg border px-3 py-2 text-sm font-medium ${active ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white hover:border-slate-500'} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-300 disabled:line-through`}>
                  {s}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}
