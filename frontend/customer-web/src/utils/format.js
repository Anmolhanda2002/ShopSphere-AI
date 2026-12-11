import { API_ORIGIN } from '../constants';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Money from the API is integer paise. */
export function formatPrice(paise) {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) return '—';
  return inr.format(Number(paise) / 100);
}

/** Prices in filters/facets are rupees. */
export function formatRupees(rupees) {
  if (rupees === null || rupees === undefined || rupees === '') return '—';
  return inr.format(Number(rupees));
}

/** Resolves API-relative media paths (/static/..., /uploads/...) against the API origin. */
export function imageUrl(path) {
  if (!path) return null;
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  return `${API_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function formatDate(d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!d) return '';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', opts);
}

export function formatDateTime(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(d) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return formatDate(d);
}

export const titleCase = (s) => String(s || '').replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, (c) => c.toUpperCase());

/** Extracts a human message from an axios error carrying the API envelope. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data;
  if (data?.errors?.length) {
    const first = data.errors[0];
    const detail = typeof first === 'string' ? first : first?.message;
    if (detail && data.message && !/validation failed/i.test(data.message)) return `${data.message}: ${detail}`;
    if (detail) return detail;
  }
  if (data?.message) return data.message;
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the server. Check your connection.';
  return err?.message && !/status code/i.test(err.message) ? err.message : fallback;
}
