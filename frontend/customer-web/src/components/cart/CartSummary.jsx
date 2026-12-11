import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Tag, X } from 'lucide-react';
import { contentApi } from '../../services/api';
import { useCartMutations } from '../../hooks/useCart';
import { formatPrice } from '../../utils/format';

export function CouponBox({ cart }) {
  const [code, setCode] = useState('');
  const [showOffers, setShowOffers] = useState(false);
  const { applyCoupon, removeCoupon } = useCartMutations();
  const { data: coupons } = useQuery({ queryKey: ['coupons'], queryFn: contentApi.coupons, enabled: showOffers, staleTime: 5 * 60_000 });
  const c = cart?.coupon;
  return (
    <div className="space-y-2">
      {c ? (
        <div className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${c.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
          <span><Tag className="mr-1 inline h-4 w-4" aria-hidden="true" /><strong>{c.code}</strong> {c.valid ? `applied — you save ${formatPrice(c.discount)}` : `— ${c.message || 'not applicable'}`}</span>
          <button type="button" onClick={() => removeCoupon.mutate()} className="shrink-0 rounded p-0.5 hover:bg-white/60" aria-label={`Remove coupon ${c.code}`}><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) applyCoupon.mutate(code.trim().toUpperCase(), { onSuccess: () => setCode('') }); }}>
          <label htmlFor="coupon" className="sr-only">Coupon code</label>
          <input id="coupon" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={30} placeholder="Coupon code" className="input py-2 uppercase" />
          <button type="submit" className="btn-secondary py-2" disabled={!code.trim() || applyCoupon.isPending}>Apply</button>
        </form>
      )}
      <button type="button" className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => setShowOffers((s) => !s)} aria-expanded={showOffers}>{showOffers ? 'Hide offers' : 'View available offers'}</button>
      {showOffers && (
        <ul className="space-y-2">
          {(coupons || []).length === 0 && <li className="text-xs text-slate-500">No public offers right now.</li>}
          {(coupons || []).map((cp) => (
            <li key={cp._id} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2">
              <div className="text-xs"><p className="font-bold text-slate-900">{cp.code}</p><p className="text-slate-600">{cp.description}</p></div>
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => applyCoupon.mutate(cp.code)} disabled={applyCoupon.isPending}>Apply</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Totals exactly as computed by the backend (never recalculated on the client). */
export default function CartSummary({ totals, coupon, children, shippingLabel }) {
  if (!totals) return null;
  const row = 'flex justify-between text-sm';
  return (
    <div className="space-y-2.5">
      <div className={row}><span className="text-slate-600">Subtotal ({totals.itemCount} item{totals.itemCount === 1 ? '' : 's'})</span><span>{formatPrice(totals.subtotal)}</span></div>
      {totals.discount > 0 && <div className={`${row} text-emerald-700`}><span>Discount{coupon?.code ? ` (${coupon.code})` : ''}</span><span>−{formatPrice(totals.discount)}</span></div>}
      <div className={row}><span className="text-slate-600">{shippingLabel || 'Shipping'}</span><span>{totals.shipping ? formatPrice(totals.shipping) : 'Free'}</span></div>
      {totals.codFee > 0 && <div className={row}><span className="text-slate-600">COD fee</span><span>{formatPrice(totals.codFee)}</span></div>}
      <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900"><span>Total</span><span>{formatPrice(totals.total)}</span></div>
      {totals.tax > 0 && <p className="text-right text-xs text-slate-500">Includes {formatPrice(totals.tax)} GST</p>}
      {totals.freeShippingRemaining > 0 && <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">Add {formatPrice(totals.freeShippingRemaining)} more for free standard delivery.</p>}
      {children}
    </div>
  );
}
