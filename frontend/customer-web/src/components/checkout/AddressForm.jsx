import { useState } from 'react';
import { Field } from '../common/ui';

export const INDIAN_STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

const EMPTY = { label: 'Home', fullName: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', postalCode: '', isDefault: false };

/** Mirrors the backend validator (validators/index.js `address`); the backend re-validates. */
export function validateAddress(a) {
  const e = {};
  if (!a.fullName || a.fullName.trim().length < 2) e.fullName = 'Enter the full name';
  if (!/^\+?[0-9]{10,13}$/.test((a.phone || '').trim())) e.phone = 'Enter a valid 10-digit phone number';
  if (!a.line1 || a.line1.trim().length < 3) e.line1 = 'Enter the address';
  if (!a.city || a.city.trim().length < 2) e.city = 'Enter the city';
  if (!a.state) e.state = 'Select the state';
  if (!/^[1-9]\d{5}$/.test((a.postalCode || '').trim())) e.postalCode = 'Enter a valid 6-digit PIN code';
  return e;
}

/** Strips empty optional fields so the API's optional validators are satisfied. */
export function cleanAddress(a, { withMeta = true } = {}) {
  const out = {};
  for (const k of ['fullName', 'phone', 'line1', 'line2', 'landmark', 'city', 'state', 'postalCode']) {
    const v = typeof a[k] === 'string' ? a[k].trim() : a[k];
    if (v) out[k] = v;
  }
  if (withMeta) {
    if (a.label?.trim()) out.label = a.label.trim();
    out.isDefault = Boolean(a.isDefault);
  }
  return out;
}

export default function AddressForm({ initial, onSubmit, onCancel, submitLabel = 'Save address', busy, showMeta = true, idPrefix = 'addr', serverError }) {
  const [a, setA] = useState({ ...EMPTY, ...(initial || {}) });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setA((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const errs = validateAddress(a);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSubmit(cleanAddress(a, { withMeta: showMeta }));
  };
  const id = (k) => `${idPrefix}-${k}`;
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field label="Full name" id={id('fullName')} error={errors.fullName}><input id={id('fullName')} className="input" autoComplete="name" value={a.fullName} onChange={set('fullName')} /></Field>
      <Field label="Phone" id={id('phone')} error={errors.phone}><input id={id('phone')} className="input" inputMode="tel" autoComplete="tel" value={a.phone} onChange={set('phone')} /></Field>
      <div className="sm:col-span-2"><Field label="Address (house no, building, street)" id={id('line1')} error={errors.line1}><input id={id('line1')} className="input" autoComplete="address-line1" value={a.line1} onChange={set('line1')} /></Field></div>
      <Field label="Area / locality (optional)" id={id('line2')}><input id={id('line2')} className="input" autoComplete="address-line2" value={a.line2} onChange={set('line2')} /></Field>
      <Field label="Landmark (optional)" id={id('landmark')}><input id={id('landmark')} className="input" value={a.landmark} onChange={set('landmark')} /></Field>
      <Field label="City" id={id('city')} error={errors.city}><input id={id('city')} className="input" autoComplete="address-level2" value={a.city} onChange={set('city')} /></Field>
      <Field label="State" id={id('state')} error={errors.state}>
        <select id={id('state')} className="input" autoComplete="address-level1" value={a.state} onChange={set('state')}>
          <option value="">Select state</option>
          {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </Field>
      <Field label="PIN code" id={id('postalCode')} error={errors.postalCode}><input id={id('postalCode')} className="input" inputMode="numeric" maxLength={6} autoComplete="postal-code" value={a.postalCode} onChange={(e) => setA((x) => ({ ...x, postalCode: e.target.value.replace(/\D/g, '') }))} /></Field>
      {showMeta && (
        <>
          <Field label="Label" id={id('label')}><input id={id('label')} className="input" maxLength={30} value={a.label} onChange={set('label')} placeholder="Home, Work…" /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" checked={a.isDefault} onChange={set('isDefault')} className="h-4 w-4 rounded border-slate-300 text-brand-600" /> Make this my default address</label>
        </>
      )}
      {serverError && <p className="text-sm text-red-600 sm:col-span-2" role="alert">{serverError}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
        {onCancel && <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
