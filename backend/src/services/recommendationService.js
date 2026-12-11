'use strict';
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const RecentlyViewed = require('../models/RecentlyViewed');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { LIST_PROJECTION } = require('./productSearchService');

const PUBLIC = { status: 'active', deletedAt: null };

/** Same category, similar price band, shared attributes/brand — deterministic scoring. */
async function related(productId, limit = 12) {
  const p = await Product.findById(productId).select('category brand price attrs gender colors').lean();
  if (!p) throw ApiError.notFound('Product not found');
  const candidates = await Product.find({ ...PUBLIC, _id: { $ne: p._id }, category: p.category, price: { $gte: p.price * 0.5, $lte: p.price * 1.8 } })
    .select({ ...LIST_PROJECTION, attrs: 1 }).limit(80).lean();
  const attrSet = new Set((p.attrs || []).map((a) => `${a.k}=${a.v}`));
  const scored = candidates.map((c) => {
    let score = 0;
    if (String(c.brand) === String(p.brand)) score += 2;
    if (c.gender && c.gender === p.gender) score += 1;
    score += (c.attrs || []).filter((a) => attrSet.has(`${a.k}=${a.v}`)).length;
    score += (c.colors || []).filter((x) => (p.colors || []).includes(x)).length * 0.5;
    score += Math.min(2, (c.rating?.average || 0) / 2.5);
    score -= Math.abs(c.price - p.price) / p.price;
    return { c, score };
  }).sort((a, b) => b.score - a.score);
  let out = scored.slice(0, limit).map((s) => { const { attrs, ...rest } = s.c; return rest; });
  if (out.length < limit) {
    const more = await Product.find({ ...PUBLIC, _id: { $nin: [p._id, ...out.map((o) => o._id)] }, category: p.category }).select(LIST_PROJECTION).sort({ salesCount: -1 }).limit(limit - out.length).lean();
    out = out.concat(more);
  }
  return out;
}

/** Co-purchase analysis from real orders; falls back to complementary best-sellers in the same root category. */
async function frequentlyBoughtTogether(productId, limit = 4) {
  const id = new mongoose.Types.ObjectId(String(productId));
  const rows = await Order.aggregate([
    { $match: { 'items.product': id, status: { $nin: ['cancelled', 'payment_failed'] } } },
    { $limit: 500 },
    { $unwind: '$items' },
    { $match: { 'items.product': { $ne: id } } },
    { $group: { _id: '$items.product', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: limit },
  ]);
  let products = [];
  let basis = 'co_purchase';
  if (rows.length) {
    const ps = await Product.find({ _id: { $in: rows.map((r) => r._id) }, ...PUBLIC }).select(LIST_PROJECTION).lean();
    const byId = new Map(ps.map((p) => [String(p._id), p]));
    products = rows.map((r) => byId.get(String(r._id))).filter(Boolean);
  }
  if (products.length < limit) {
    const p = await Product.findById(id).select('rootCategory category price').lean();
    if (p) {
      const fill = await Product.find({ ...PUBLIC, rootCategory: p.rootCategory, category: { $ne: p.category }, _id: { $nin: [id, ...products.map((x) => x._id)] }, price: { $lte: p.price } })
        .select(LIST_PROJECTION).sort({ salesCount: -1 }).limit(limit - products.length).lean();
      if (!rows.length) basis = 'complementary_bestsellers';
      products = products.concat(fill);
    }
  }
  return { products, basis };
}

/**
 * Personalised recommendations from the user's purchases and browsing. Only labelled
 * personalized when such history exists and the user has not disabled personalization.
 */
async function forUser(userId, limit = 12) {
  if (userId) {
    const user = await User.findById(userId).select('preferences').lean();
    if (user?.preferences?.personalization !== false) {
      const [viewed, ordered] = await Promise.all([
        RecentlyViewed.find({ user: userId }).sort({ viewedAt: -1 }).limit(20).lean(),
        Order.find({ user: userId, status: { $nin: ['cancelled', 'payment_failed'] } }).sort({ createdAt: -1 }).limit(10).select('items.product items.category').lean(),
      ]);
      const seen = new Set([...viewed.map((v) => String(v.product)), ...ordered.flatMap((o) => o.items.map((i) => String(i.product)))]);
      if (seen.size) {
        const history = await Product.find({ _id: { $in: [...seen].map((s) => new mongoose.Types.ObjectId(s)) } }).select('category brand price').lean();
        const catWeight = {};
        const brandWeight = {};
        for (const h of history) {
          catWeight[h.category] = (catWeight[h.category] || 0) + 1;
          brandWeight[h.brand] = (brandWeight[h.brand] || 0) + 1;
        }
        const topCats = Object.entries(catWeight).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => new mongoose.Types.ObjectId(c));
        const candidates = await Product.find({ ...PUBLIC, category: { $in: topCats }, _id: { $nin: [...seen].map((s) => new mongoose.Types.ObjectId(s)) }, totalStock: { $gt: 0 } })
          .select(LIST_PROJECTION).sort({ salesCount: -1 }).limit(100).lean();
        const scored = candidates.map((c) => ({ c, s: (catWeight[c.category] || 0) * 2 + (brandWeight[c.brand] || 0) + (c.rating?.average || 0) / 2 }))
          .sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.c);
        if (scored.length) return { products: scored, personalized: true, basis: 'purchase_and_browsing_history' };
      }
    }
  }
  const popular = await Product.find({ ...PUBLIC, totalStock: { $gt: 0 } }).select(LIST_PROJECTION).sort({ salesCount: -1, 'rating.average': -1 }).limit(limit).lean();
  return { products: popular, personalized: false, basis: 'popular' };
}

module.exports = { related, frequentlyBoughtTogether, forUser };
