/** Safe localStorage helpers (private mode / blocked storage must never crash the app). */
export function readJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
export function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

let cachedGuestId = null;
/** Stable guest id (backend accepts /^[a-zA-Z0-9-]{16,64}$/) used for guest cart, chat and voice. */
export function getGuestId() {
  if (cachedGuestId) return cachedGuestId;
  let id = null;
  try { id = localStorage.getItem('ss_guest_id'); } catch { /* ignore */ }
  if (!id || !/^[a-zA-Z0-9-]{16,64}$/.test(id)) {
    id = uuid();
    try { localStorage.setItem('ss_guest_id', id); } catch { /* ignore */ }
  }
  cachedGuestId = id;
  return id;
}

/** Guest order access tokens (returned once by POST /orders), keyed by order number. */
export function saveGuestOrderToken(orderNumber, token) {
  if (!orderNumber || !token) return;
  const all = readJSON('ss_guest_orders', {});
  all[orderNumber] = token;
  writeJSON('ss_guest_orders', all);
}
export function getGuestOrderToken(orderNumber) {
  return readJSON('ss_guest_orders', {})[orderNumber] || null;
}

/** Recently viewed product ids for guests (signed-in users get the server-side list). */
export function pushRecentlyViewed(id) {
  if (!id) return;
  const list = readJSON('ss_recent_products', []).filter((x) => x !== id);
  list.unshift(id);
  writeJSON('ss_recent_products', list.slice(0, 20));
}
export const getRecentlyViewedIds = () => readJSON('ss_recent_products', []).filter((x) => /^[a-f0-9]{24}$/.test(x));

export function pushRecentSearch(q) {
  const term = String(q || '').trim();
  if (!term) return;
  const list = readJSON('ss_recent_searches', []).filter((x) => x.toLowerCase() !== term.toLowerCase());
  list.unshift(term);
  writeJSON('ss_recent_searches', list.slice(0, 8));
}
export const getRecentSearches = () => readJSON('ss_recent_searches', []);
export const clearRecentSearches = () => writeJSON('ss_recent_searches', []);
