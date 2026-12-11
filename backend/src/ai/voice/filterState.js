'use strict';
const { filtersSchema } = require('./intentSchema');

/**
 * Structured filter state shared by voice, chat, the product listing UI and URL params.
 * Canonical shape: { q, category, subcategory, brand[], color[], size[], material[], gender,
 * minPrice, maxPrice, minRating, minDiscount, inStock, sort, attrs{} }. Prices are rupees.
 */
const ARRAY_KEYS = ['brand', 'color', 'size', 'material'];

function clean(f) {
  const out = {};
  for (const [k, v] of Object.entries(f || {})) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (Array.isArray(v) && !v.length) continue;
    if (k === 'attrs' && (!v || !Object.keys(v).length)) continue;
    out[k] = v;
  }
  return out;
}

/** Normalises filters coming from a client (URL-shaped strings) into the canonical typed shape. */
function fromClient(raw = {}) {
  const f = {};
  const arr = (v) => (Array.isArray(v) ? v : String(v).split(',')).map((s) => String(s).trim()).filter(Boolean);
  for (const [k, v] of Object.entries(raw || {})) {
    if (v === undefined || v === null || v === '') continue;
    if (ARRAY_KEYS.includes(k)) f[k] = arr(v);
    else if (['minPrice', 'maxPrice', 'minRating', 'minDiscount'].includes(k)) { const n = Number(v); if (Number.isFinite(n)) f[k] = n; }
    else if (k === 'inStock') f[k] = v === true || v === 'true';
    else if (['q', 'category', 'subcategory', 'gender', 'sort'].includes(k)) f[k] = String(v);
    else if (k === 'attrs' && typeof v === 'object') f.attrs = Object.fromEntries(Object.entries(v).map(([a, b]) => [a, arr(b)]));
    else if (/^attr_[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(k)) f.attrs = { ...(f.attrs || {}), [k.slice(5)]: arr(v) };
  }
  if (f.brand) f.brand = f.brand.map((b) => b.toLowerCase());
  const parsed = filtersSchema.safeParse(clean(f));
  return parsed.success ? parsed.data : clean({ category: f.category, sort: f.sort });
}

/**
 * Applies a patch on top of the current state WITHOUT touching unrelated filters.
 * - additive: union array values ("also show blue")
 * - gender change while a gender collection is selected switches to the matching collection
 */
function merge(current = {}, patch = {}, { additive = false, vocab } = {}) {
  const next = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (ARRAY_KEYS.includes(k) && additive && Array.isArray(current[k])) next[k] = [...new Set([...current[k], ...v])];
    else if (k === 'attrs') next.attrs = { ...(current.attrs || {}), ...v };
    else next[k] = v;
  }
  // A new category replaces the old subcategory unless the patch set one.
  if (patch.category && patch.category !== current.category && !patch.subcategory) delete next.subcategory;
  if (vocab && patch.gender && !patch.category && next.category) {
    const cat = vocab.bySlug.get(next.category);
    if (cat?.gender && cat.gender !== patch.gender) {
      const parent = cat.parent ? vocab.byId.get(String(cat.parent)) : null;
      const swap = parent && vocab.genderCollections[parent.slug]?.[patch.gender];
      if (swap) next.category = swap; else if (parent) next.category = parent.slug;
    }
  }
  if (next.minPrice !== undefined && next.maxPrice !== undefined && next.minPrice > next.maxPrice) {
    if (patch.maxPrice !== undefined) delete next.minPrice; else delete next.maxPrice;
  }
  return clean(next);
}

function remove(current = {}, keys = [], values = []) {
  const next = { ...current };
  for (const k of keys) {
    if (k === 'price') { delete next.minPrice; delete next.maxPrice; } else if (k === 'category') { delete next.category; delete next.subcategory; } else delete next[k];
  }
  for (const { key, value } of values) {
    if (Array.isArray(next[key])) next[key] = next[key].filter((x) => x.toLowerCase() !== value.toLowerCase());
  }
  return clean(next);
}

/** Validates slugs against the live catalog; returns the filters that are valid and the problems. */
function validateAgainstCatalog(filters, vocab) {
  const problems = [];
  const out = { ...filters };
  for (const key of ['category', 'subcategory']) {
    if (out[key] && !vocab.bySlug.has(out[key])) { problems.push({ filter: key, value: out[key], reason: `There is no "${out[key]}" category` }); delete out[key]; }
  }
  if (out.brand) {
    const valid = out.brand.filter((b) => vocab.brands.some((x) => x.slug === b));
    out.brand.filter((b) => !valid.includes(b)).forEach((b) => problems.push({ filter: 'brand', value: b, reason: `We don't carry a brand called "${b}"` }));
    out.brand = valid;
  }
  return { filters: clean(out), problems };
}

/** Human-readable summary of a filter state for spoken/written confirmations. */
function describe(filters, vocab) {
  const parts = [];
  const name = (slug) => vocab?.bySlug.get(slug)?.name || slug;
  if (filters.color?.length) parts.push(filters.color.join(' and ').toLowerCase());
  if (filters.material?.length) parts.push(filters.material.join('/').toLowerCase());
  if (filters.gender && !(filters.category && vocab?.bySlug.get(filters.category)?.gender)) parts.push(`${filters.gender}'s`);
  if (filters.brand?.length) parts.push(filters.brand.map((b) => vocab?.brands.find((x) => x.slug === b)?.name || b).join(', '));
  if (filters.subcategory) parts.push(name(filters.subcategory).toLowerCase());
  else if (filters.category) parts.push(name(filters.category).toLowerCase());
  else parts.push('products');
  if (filters.q) parts.push(`matching "${filters.q}"`);
  if (filters.size?.length) parts.push(`in size ${filters.size.join('/')}`);
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined) parts.push(`between ₹${filters.minPrice.toLocaleString('en-IN')} and ₹${filters.maxPrice.toLocaleString('en-IN')}`);
  else if (filters.maxPrice !== undefined) parts.push(`under ₹${filters.maxPrice.toLocaleString('en-IN')}`);
  else if (filters.minPrice !== undefined) parts.push(`above ₹${filters.minPrice.toLocaleString('en-IN')}`);
  if (filters.minRating) parts.push(`rated ${filters.minRating}+`);
  if (filters.minDiscount) parts.push(`with ${filters.minDiscount}%+ off`);
  if (filters.inStock) parts.push('in stock');
  for (const [k, v] of Object.entries(filters.attrs || {})) parts.push(`${k} ${v.join('/')}`);
  const sortLabel = { price_asc: 'lowest price first', price_desc: 'highest price first', rating: 'top rated first', newest: 'newest first', bestselling: 'best sellers first', popularity: 'most popular first', discount: 'biggest discount first' }[filters.sort];
  return `${parts.join(' ')}${sortLabel ? `, sorted by ${sortLabel}` : ''}`;
}

module.exports = { fromClient, merge, remove, validateAgainstCatalog, describe, clean, ARRAY_KEYS };
