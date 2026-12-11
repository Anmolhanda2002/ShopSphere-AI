'use strict';
/**
 * Allowlisted navigation targets. The AI/voice layer may only return one of these targets; the
 * route is built server-side from validated params. Clients execute internal routes only.
 * `screen` is the Expo Router path used by the mobile app.
 */
const TARGETS = Object.freeze({
  home: { route: '/', screen: '/(tabs)' },
  'product-listing': { route: '/products', screen: '/products' },
  product: { route: '/products/:slug', screen: '/product/:slug', params: ['slug'] },
  categories: { route: '/categories', screen: '/(tabs)/categories' },
  cart: { route: '/cart', screen: '/(tabs)/cart' },
  wishlist: { route: '/wishlist', screen: '/wishlist' },
  orders: { route: '/account/orders', screen: '/orders' },
  'order-detail': { route: '/account/orders/:id', screen: '/orders/:id', params: ['id'] },
  profile: { route: '/account/profile', screen: '/(tabs)/account' },
  addresses: { route: '/account/addresses', screen: '/addresses' },
  notifications: { route: '/account/notifications', screen: '/notifications' },
  returns: { route: '/account/returns', screen: '/orders' },
  checkout: { route: '/checkout', screen: '/checkout' },
  support: { route: '/support', screen: '/support' },
  login: { route: '/login', screen: '/login' },
  assistant: { route: '/assistant', screen: '/assistant' },
});

const FILTER_KEYS = ['q', 'category', 'subcategory', 'brand', 'color', 'size', 'material', 'gender', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock', 'sort'];

/** Serialises a canonical filter state to URL query params (arrays comma-joined). */
function filtersToQuery(filters = {}) {
  const qp = new URLSearchParams();
  for (const k of FILTER_KEYS) {
    const v = filters[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || v === false) continue;
    qp.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  for (const [k, v] of Object.entries(filters.attrs || {})) {
    if (/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(k) && v?.length) qp.set(`attr_${k}`, Array.isArray(v) ? v.join(',') : String(v));
  }
  return qp.toString();
}

function buildNavigation(target, params = {}, filters) {
  const t = TARGETS[target];
  if (!t) return null;
  let route = t.route;
  let screen = t.screen;
  for (const p of t.params || []) {
    const v = params[p];
    if (!v || !/^[a-zA-Z0-9-_]{1,120}$/.test(String(v))) return null;
    route = route.replace(`:${p}`, encodeURIComponent(v));
    screen = screen.replace(`:${p}`, encodeURIComponent(v));
  }
  const query = target === 'product-listing' && filters ? filtersToQuery(filters) : '';
  return { target, route: query ? `${route}?${query}` : route, screen, params: { ...params }, query };
}

module.exports = { TARGETS, FILTER_KEYS, filtersToQuery, buildNavigation };
