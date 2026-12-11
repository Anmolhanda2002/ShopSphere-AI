import { API_URL } from '../constants';

/** Money is integer paise in the API. */
export const formatINR = (paise) => {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) return '—';
  return `₹${(Number(paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};
/** Rupees (form input) -> integer paise. Returns undefined for empty input. */
export const toPaise = (rupees) => {
  if (rupees === '' || rupees === null || rupees === undefined) return undefined;
  const n = Number(String(rupees).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
};
export const toRupees = (paise) => (paise === null || paise === undefined ? '' : Number(paise) / 100);

export const formatDate = (d, withTime = false) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', withTime ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' });
};
export const formatNumber = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'));
export const humanize = (s) => String(s ?? '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** API-relative assets (/static, /uploads) are served by the backend origin. */
export const assetUrl = (url) => {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/.test(url)) return url;
  return `${API_URL}${url.startsWith('/') ? '' : '/'}${url}`;
};

export const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const toDateTimeInput = (d) => {
  if (!d) return '';
  const date = new Date(d);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/** Removes empty strings/undefined so optional fields are not sent. */
export const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v !== undefined && !(typeof v === 'number' && Number.isNaN(v))));

export const errorMessage = (err) => {
  const d = err?.response?.data;
  if (d?.errors?.length) return `${d.message}: ${d.errors.slice(0, 3).map((e) => `${e.path || e.location || ''} ${e.message}`.trim()).join('; ')}`;
  return d?.message || err?.message || 'Something went wrong';
};

export const hasPermission = (user, perm) => Boolean(perm === undefined || user?.permissions?.includes(perm));
