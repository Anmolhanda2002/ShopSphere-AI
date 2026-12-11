'use strict';
const mongoose = require('mongoose');
const Product = require('../models/Product');
const SearchLog = require('../models/SearchLog');
const cache = require('./cacheService');
const { getVocabulary } = require('./catalogVocabulary');
const { parseShoppingQuery } = require('./queryParser');
const { escapeRegex } = require('../utils/text');
const { SORT_OPTIONS, SORT_ALIASES } = require('../constants');
const { buildPagination } = require('../utils/pagination');

const LIST_PROJECTION = {
  name: 1, slug: 1, sku: 1, brand: 1, brandName: 1, category: 1, gender: 1, images: { $slice: 2 }, price: 1, maxPrice: 1, compareAtPrice: 1,
  discountPercent: 1, rating: 1, inStock: 1, totalStock: 1, colors: 1, sizes: 1, isBestseller: 1, isNewArrival: 1, isFeatured: 1,
  createdAt: 1, shortDescription: 1, material: 1, salesCount: 1,
  'variants._id': 1, 'variants.sku': 1, 'variants.size': 1, 'variants.color': 1, 'variants.colorHex': 1, 'variants.price': 1,
  'variants.compareAtPrice': 1, 'variants.stock': 1, 'variants.isActive': 1,
};

const DEFAULT_FILTER_DEFS = [
  { key: 'brand', label: 'Brand', type: 'multi' },
  { key: 'price', label: 'Price', type: 'range' },
  { key: 'rating', label: 'Rating', type: 'multi' },
  { key: 'discount', label: 'Discount', type: 'multi' },
  { key: 'availability', label: 'Availability', type: 'boolean' },
];

const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean).slice(0, 20);

/** Normalises raw query params (URL / voice / AI) into a canonical filter object. Prices are in rupees. */
function normalizeParams(raw = {}) {
  const f = {};
  if (raw.q) f.q = String(raw.q).slice(0, 200);
  if (raw.category) f.category = String(raw.category).toLowerCase();
  if (raw.subcategory) f.subcategory = String(raw.subcategory).toLowerCase();
  const brands = list(raw.brand ?? raw.brands).map((b) => b.toLowerCase());
  if (brands.length) f.brands = brands;
  const colors = list(raw.color ?? raw.colors);
  if (colors.length) f.colors = colors.map((c) => c.replace(/\b\w/g, (m) => m.toUpperCase()));
  const sizes = list(raw.size ?? raw.sizes);
  if (sizes.length) f.sizes = sizes.map((s) => s.toUpperCase());
  const materials = list(raw.material);
  if (materials.length) f.materials = materials.map((m) => m.replace(/\b\w/g, (x) => x.toUpperCase()));
  if (raw.gender && ['men', 'women', 'kids', 'unisex'].includes(String(raw.gender).toLowerCase())) f.gender = String(raw.gender).toLowerCase();
  for (const k of ['minPrice', 'maxPrice', 'minRating', 'minDiscount']) {
    if (raw[k] !== undefined && raw[k] !== '' && Number.isFinite(Number(raw[k])) && Number(raw[k]) >= 0) f[k] = Number(raw[k]);
  }
  if (raw.inStock === true || raw.inStock === 'true') f.inStock = true;
  const attrs = { ...(raw.attrs || {}) };
  for (const [k, v] of Object.entries(raw)) {
    const m = /^attr_([a-zA-Z][a-zA-Z0-9]{0,30})$/.exec(k);
    if (m) attrs[m[1]] = v;
  }
  const attrEntries = Object.entries(attrs).map(([k, v]) => [k, list(v)]).filter(([, v]) => v.length);
  if (attrEntries.length) f.attrs = Object.fromEntries(attrEntries);
  if (raw.tag && ['featured', 'bestseller', 'new'].includes(raw.tag)) f.tag = raw.tag;
  const sort = SORT_ALIASES[raw.sort] || raw.sort;
  if (sort && SORT_OPTIONS[sort]) f.sort = sort;
  return f;
}

/** Find filter definitions for the most specific category, inheriting from ancestors. */
function filterDefsFor(vocab, slugs) {
  for (const slug of slugs.filter(Boolean)) {
    let c = vocab.bySlug.get(slug);
    while (c) {
      if (c.filters?.length) return c.filters;
      c = c.parent ? vocab.byId.get(String(c.parent)) : null;
    }
  }
  return DEFAULT_FILTER_DEFS;
}

/**
 * Builds the MongoDB match. Returns { match, contextMatch, invalid } where contextMatch excludes
 * facet-able refinements so facet counts show the available options in the current context.
 */
function buildMatch(f, vocab) {
  const invalid = [];
  const base = { status: 'active', deletedAt: null };
  const context = { ...base };
  const and = [];
  const ctxAnd = [];

  const catIds = [];
  for (const key of ['category', 'subcategory']) {
    if (!f[key]) continue;
    const c = vocab.bySlug.get(f[key]);
    if (c) catIds.push(c._id); else invalid.push({ filter: key, value: f[key], reason: 'Unknown category' });
  }
  if (catIds.length) { context.categoryPath = { $all: catIds }; }

  if (f.brands) {
    const ids = f.brands.map((s) => vocab.brands.find((b) => b.slug === s)?._id).filter(Boolean);
    const unknown = f.brands.filter((s) => !vocab.brands.find((b) => b.slug === s));
    unknown.forEach((u) => invalid.push({ filter: 'brand', value: u, reason: 'Unknown brand' }));
    if (ids.length) and.push({ brand: { $in: ids } });
    else if (f.brands.length) and.push({ _id: null }); // explicitly requested only unknown brands -> no results
  }
  if (f.colors) and.push({ colors: { $in: f.colors } });
  if (f.sizes) and.push({ sizes: { $in: f.sizes } });
  if (f.materials) and.push({ material: { $in: f.materials } });
  if (f.gender) and.push({ gender: f.gender === 'unisex' ? 'unisex' : { $in: [f.gender, 'unisex'] } });
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    const p = {};
    if (f.minPrice !== undefined) p.$gte = Math.round(f.minPrice * 100);
    if (f.maxPrice !== undefined) p.$lte = Math.round(f.maxPrice * 100);
    if (p.$gte !== undefined && p.$lte !== undefined && p.$gte > p.$lte) invalid.push({ filter: 'price', reason: 'Minimum price is greater than maximum price' });
    and.push({ price: p });
  }
  if (f.minRating !== undefined) and.push({ 'rating.average': { $gte: f.minRating } });
  if (f.minDiscount !== undefined) and.push({ discountPercent: { $gte: f.minDiscount } });
  if (f.inStock) and.push({ totalStock: { $gt: 0 } });
  if (f.attrs) for (const [k, v] of Object.entries(f.attrs)) and.push({ attrs: { $elemMatch: { k, v: { $in: v } } } });
  if (f.tag === 'featured') ctxAnd.push({ isFeatured: true });
  if (f.tag === 'bestseller') ctxAnd.push({ isBestseller: true });
  if (f.tag === 'new') ctxAnd.push({ isNewArrival: true });

  const contextMatch = ctxAnd.length ? { ...context, $and: ctxAnd } : context;
  const all = [...ctxAnd, ...and];
  const match = all.length ? { ...context, $and: all } : { ...context };
  return { match, contextMatch, invalid };
}

function withText(match, terms, mode) {
  if (!terms.length) return match;
  if (mode === 'text') return { ...match, $text: { $search: terms.join(' ') } };
  const regexes = terms.map((t) => {
    const re = new RegExp(escapeRegex(t.replace(/s$/, '')), 'i');
    return { $or: [{ name: re }, { brandName: re }, { tags: re }, { searchKeywords: re }, { material: re }] };
  });
  return { ...match, $and: [...(match.$and || []), ...regexes] };
}

async function computeFacets(contextMatch, defs) {
  const attrKeys = defs.filter((d) => d.key.startsWith('attr.')).map((d) => d.key.slice(5));
  const pipeline = [
    { $match: contextMatch },
    {
      $facet: {
        brands: [{ $group: { _id: '$brand', name: { $first: '$brandName' }, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 40 }],
        colors: [{ $unwind: '$colors' }, { $group: { _id: '$colors', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 30 }],
        sizes: [{ $unwind: '$sizes' }, { $group: { _id: '$sizes', count: { $sum: 1 } } }, { $limit: 40 }],
        materials: [{ $match: { material: { $type: 'string' } } }, { $group: { _id: '$material', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 25 }],
        genders: [{ $match: { gender: { $type: 'string' } } }, { $group: { _id: '$gender', count: { $sum: 1 } } }],
        price: [{ $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }],
        attrs: attrKeys.length
          ? [{ $unwind: '$attrs' }, { $match: { 'attrs.k': { $in: attrKeys } } }, { $group: { _id: { k: '$attrs.k', v: '$attrs.v' }, count: { $sum: 1 } } }, { $sort: { count: -1 } }]
          : [{ $match: { _id: { $exists: false } } }], // empty sub-pipeline ($limit: 0 is rejected by MongoDB)
        total: [{ $count: 'n' }],
      },
    },
  ];
  const [r] = await Product.aggregate(pipeline);
  const Brand = mongoose.model('Brand');
  const brandDocs = await Brand.find({ _id: { $in: r.brands.map((b) => b._id) } }).select('slug').lean();
  const slugById = new Map(brandDocs.map((b) => [String(b._id), b.slug]));
  const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
  const sizeRank = (s) => (SIZE_ORDER.includes(s) ? SIZE_ORDER.indexOf(s) : 100 + (parseFloat(s) || 0));
  const attributes = {};
  for (const a of r.attrs) { (attributes[a._id.k] = attributes[a._id.k] || []).push({ value: a._id.v, count: a.count }); }
  return {
    brands: r.brands.map((b) => ({ value: slugById.get(String(b._id)), label: b.name, count: b.count })).filter((b) => b.value),
    colors: r.colors.map((c) => ({ value: c._id, count: c.count })),
    sizes: r.sizes.map((s) => ({ value: s._id, count: s.count })).sort((a, b) => sizeRank(a.value) - sizeRank(b.value)),
    materials: r.materials.map((m) => ({ value: m._id, count: m.count })),
    genders: r.genders.map((g) => ({ value: g._id, count: g.count })),
    price: r.price[0] ? { min: Math.floor(r.price[0].min / 100), max: Math.ceil(r.price[0].max / 100) } : { min: 0, max: 0 },
    attributes,
    contextTotal: r.total[0]?.n || 0,
  };
}

/**
 * Database-side product search with filtering, sorting, pagination and facets.
 * Never fetches the whole catalog. Used by REST, AI tools and voice actions.
 */
async function search(rawParams = {}, { page = 1, limit = 24, includeFacets = false, userId, source = 'search', log = true } = {}) {
  const vocab = await getVocabulary();
  const explicit = normalizeParams(rawParams);
  let parsed = null;
  let f = { ...explicit };

  if (explicit.q) {
    // SKU lookup
    const skuLike = /^[A-Z0-9]{2,}(-[A-Z0-9]+){1,6}$/i.test(explicit.q.trim());
    if (skuLike) {
      const sku = explicit.q.trim().toUpperCase();
      const product = await Product.findOne({ status: 'active', deletedAt: null, $or: [{ sku }, { 'variants.sku': sku }] }).select(LIST_PROJECTION).lean();
      if (product) {
        return { products: [product], pagination: buildPagination(1, limit, 1), facets: null, appliedFilters: f, meta: { matchedBy: 'sku' } };
      }
    }
    parsed = parseShoppingQuery(explicit.q, vocab);
    // Derived filters fill gaps only; explicit URL params always win.
    const d = parsed.filters;
    for (const k of ['category', 'subcategory', 'gender', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock']) if (f[k] === undefined && d[k] !== undefined) f[k] = d[k];
    if (!f.brands && d.brands) f.brands = d.brands;
    if (!f.colors && d.colors) f.colors = d.colors;
    if (!f.sizes && d.sizes) f.sizes = d.sizes;
    if (!f.materials && d.material) f.materials = [d.material];
    if (d.attrs) f.attrs = { ...Object.fromEntries(Object.entries(d.attrs).map(([k, v]) => [k, [v]])), ...(f.attrs || {}) };
    if (!f.sort && parsed.sort) f.sort = parsed.sort;
  }

  const { match, contextMatch, invalid } = buildMatch(f, vocab);
  const terms = parsed ? parsed.textTerms : [];
  const sortKey = f.sort || (terms.length ? 'relevance' : 'popularity');
  const skip = (page - 1) * limit;

  const runQuery = async (mode) => {
    const m = withText(match, terms, mode);
    let sort = SORT_OPTIONS[sortKey];
    const projection = { ...LIST_PROJECTION };
    if (mode === 'text' && sortKey === 'relevance') { sort = { score: { $meta: 'textScore' }, salesCount: -1 }; projection.score = { $meta: 'textScore' }; }
    if (!sort) sort = SORT_OPTIONS.popularity;
    const [products, total] = await Promise.all([
      Product.find(m).select(projection).sort(sort).skip(skip).limit(limit).lean(),
      Product.countDocuments(m),
    ]);
    return { products, total };
  };

  let result;
  let matchedBy = 'filters';
  let relaxed = false;
  if (terms.length) {
    result = await runQuery('text');
    matchedBy = 'text';
    if (!result.total) { result = await runQuery('regex'); matchedBy = 'partial'; }
    if (!result.total && (f.category || f.brands || f.colors)) {
      // Structured filters matched but the extra words did not: relax the free-text part and say so.
      const m = match;
      const [products, total] = await Promise.all([
        Product.find(m).select(LIST_PROJECTION).sort(SORT_OPTIONS[f.sort] || SORT_OPTIONS.popularity).skip(skip).limit(limit).lean(),
        Product.countDocuments(m),
      ]);
      result = { products, total };
      relaxed = true;
      matchedBy = 'filters';
    }
  } else {
    result = await runQuery('none');
  }

  let facets = null;
  if (includeFacets) {
    const defs = filterDefsFor(vocab, [f.subcategory, f.category]);
    const ctx = withText(contextMatch, relaxed ? [] : terms, matchedBy === 'text' ? 'text' : 'regex');
    const key = `facets:${JSON.stringify(ctx)}`;
    facets = await cache.wrap(key, 120, () => computeFacets(ctx, defs));
    facets.filterDefinitions = defs;
  }

  if (log && explicit.q) {
    SearchLog.create({ query: explicit.q.toLowerCase().slice(0, 200), user: userId, resultCount: result.total, source }).catch(() => {});
  }

  return {
    products: result.products,
    pagination: buildPagination(page, limit, result.total),
    facets,
    appliedFilters: { ...f, sort: f.sort || (terms.length ? 'relevance' : 'popularity') },
    meta: {
      matchedBy,
      relaxed,
      textTerms: terms,
      corrections: parsed?.corrections || [],
      interpreted: parsed ? parsed.filters : undefined,
      invalidFilters: invalid,
    },
  };
}

/** Lightweight autocomplete: products, categories, brands, plus popular & recent searches. */
async function suggest(q, { userId } = {}) {
  const vocab = await getVocabulary();
  const query = String(q || '').trim().toLowerCase().slice(0, 100);
  const popular = await cache.wrap('search:popular', 300, () => SearchLog.aggregate([
    { $match: { createdAt: { $gte: new Date(Date.now() - 30 * 86400000) }, resultCount: { $gt: 0 } } },
    { $group: { _id: '$query', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 8 },
  ]));
  const recent = userId
    ? await SearchLog.aggregate([
      { $match: { user: new mongoose.Types.ObjectId(String(userId)) } },
      { $sort: { createdAt: -1 } }, { $group: { _id: '$query', at: { $first: '$createdAt' } } }, { $sort: { at: -1 } }, { $limit: 6 },
    ])
    : [];
  if (query.length < 2) {
    return { products: [], categories: [], brands: [], popular: popular.map((p) => p._id), recent: recent.map((r) => r._id) };
  }
  const re = new RegExp(`(^|\\s)${escapeRegex(query)}`, 'i');
  const parsed = parseShoppingQuery(query, vocab);
  const corrected = parsed.corrections.length ? parsed.corrections.reduce((s, c) => s.replace(c.from, c.to), query) : null;
  const products = await Product.find({ status: 'active', deletedAt: null, $or: [{ name: re }, { brandName: re }, { sku: query.toUpperCase() }] })
    .select('name slug brandName price images').sort({ salesCount: -1 }).limit(6).lean();
  const categories = vocab.categories.filter((c) => re.test(c.name) || (parsed.filters.category === c.slug) || (parsed.filters.subcategory === c.slug)).slice(0, 5).map((c) => ({ name: c.name, slug: c.slug }));
  const brands = vocab.brands.filter((b) => re.test(b.name) || (parsed.filters.brands || []).includes(b.slug)).slice(0, 5).map((b) => ({ name: b.name, slug: b.slug }));
  return {
    products: products.map((p) => ({ name: p.name, slug: p.slug, brandName: p.brandName, price: p.price, image: p.images?.[0]?.url })),
    categories,
    brands,
    didYouMean: corrected && corrected !== query ? corrected : null,
    popular: popular.filter((p) => p._id.includes(query)).map((p) => p._id).slice(0, 4),
    recent: recent.map((r) => r._id).filter((r) => r.includes(query)).slice(0, 4),
  };
}

module.exports = { search, suggest, normalizeParams, buildMatch, filterDefsFor, LIST_PROJECTION };
