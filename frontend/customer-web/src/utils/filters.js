import { ARRAY_FILTER_KEYS, ATTR_PREFIX, LIST_FILTER_KEYS } from '../constants';

/**
 * The URL query string is the single source of truth for product-listing filters.
 * It uses exactly the shape the backend search API and the voice engine produce
 * (src/ai/voice/navigation.js filtersToQuery): category, subcategory, brand=a,b, color=Black,Blue,
 * size, material, gender, minPrice/maxPrice (rupees), minRating, minDiscount, inStock=true, sort,
 * attr_<key>=v1,v2, q, page.
 */
export const splitList = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);
const ATTR_RE = /^attr_[a-zA-Z][a-zA-Z0-9]{0,30}$/;

/** Reads the canonical filter object from URLSearchParams. */
export function filtersFromParams(params) {
  const f = { attrs: {} };
  for (const k of LIST_FILTER_KEYS) {
    const v = params.get(k);
    if (v === null || v === '') continue;
    f[k] = ARRAY_FILTER_KEYS.includes(k) ? splitList(v) : v;
  }
  for (const [k, v] of params.entries()) {
    if (ATTR_RE.test(k) && v) f.attrs[k.slice(ATTR_PREFIX.length)] = splitList(v);
  }
  f.page = Math.max(1, Number(params.get('page')) || 1);
  return f;
}

/** Flat string map used both as the API query and as the voice/chat filter context. */
export function filtersToApiQuery(params, { includePage = true } = {}) {
  const out = {};
  for (const [k, v] of params.entries()) {
    if (v === '') continue;
    if (LIST_FILTER_KEYS.includes(k) || (includePage && k === 'page') || ATTR_RE.test(k)) out[k] = v;
  }
  return out;
}

/** Returns new URLSearchParams with `key` set (arrays comma-joined, empty removes) and the page reset. */
export function setParam(params, key, value) {
  const next = new URLSearchParams(params);
  const empty = value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length);
  if (empty) next.delete(key);
  else next.set(key, Array.isArray(value) ? value.join(',') : String(value));
  if (key !== 'page') next.delete('page');
  return next;
}

export function toggleListValue(params, key, value) {
  const current = splitList(params.get(key));
  const has = current.some((x) => x.toLowerCase() === String(value).toLowerCase());
  const nextList = has ? current.filter((x) => x.toLowerCase() !== String(value).toLowerCase()) : [...current, value];
  return setParam(params, key, nextList);
}

export const hasListValue = (params, key, value) => splitList(params.get(key)).some((x) => x.toLowerCase() === String(value).toLowerCase());

/** Clears every filter but keeps the free-text query and the view mode. */
export function clearAllFilters(params) {
  const next = new URLSearchParams();
  if (params.get('q')) next.set('q', params.get('q'));
  if (params.get('view')) next.set('view', params.get('view'));
  return next;
}

/** Allowlist check for internal navigation coming from the AI / voice layer (no external URLs). */
const SAFE_ROUTE = /^\/[A-Za-z0-9\-_/]*(\?[A-Za-z0-9\-_=&%.,+]*)?$/;
export function isSafeInternalRoute(route) {
  return typeof route === 'string' && route.startsWith('/') && !route.startsWith('//') && SAFE_ROUTE.test(route);
}
