'use strict';
const Promotion = require('../models/Promotion');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const { buildPagination } = require('../utils/pagination');
const { invalidateCaches } = require('./productService');
const { bus, EVENTS } = require('../events/eventBus');

async function list({ status, page = 1, limit = 25 }) {
  const filter = status ? { status } : {};
  const [items, total] = await Promise.all([
    Promotion.find(filter).populate('categories', 'name slug').populate('brands', 'name slug').sort({ startsAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Promotion.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function create(data) {
  if (!data.categories?.length && !data.brands?.length && !data.products?.length) throw ApiError.badRequest('Select at least one category, brand or product');
  const p = await Promotion.create({ ...data, status: 'scheduled' });
  await activateDue();
  return Promotion.findById(p._id).lean();
}

async function update(id, data) {
  const p = await Promotion.findById(id);
  if (!p) throw ApiError.notFound('Promotion not found');
  if (p.status !== 'scheduled') throw ApiError.badRequest('Only scheduled promotions can be edited');
  Object.assign(p, data);
  await p.save();
  return p;
}

async function restore(promo) {
  const full = await Promotion.findById(promo._id).select('+snapshot');
  const byProduct = new Map();
  for (const s of full.snapshot || []) { if (!byProduct.has(String(s.product))) byProduct.set(String(s.product), []); byProduct.get(String(s.product)).push(s); }
  for (const [pid, snaps] of byProduct) {
    // eslint-disable-next-line no-await-in-loop
    const product = await Product.findById(pid);
    if (!product) continue;
    for (const s of snaps) { const v = product.variants.find((x) => x.sku === s.sku); if (v) v.price = s.price; }
    // eslint-disable-next-line no-await-in-loop
    await product.save();
  }
}

async function cancel(id) {
  const p = await Promotion.findById(id);
  if (!p) throw ApiError.notFound('Promotion not found');
  if (p.status === 'active') await restore(p);
  p.status = 'cancelled';
  await p.save();
  await invalidateCaches();
  return p;
}

/** Scheduled job: starts due promotions (snapshotting prices) and ends expired ones (restoring them). */
async function activateDue(now = new Date()) {
  const due = await Promotion.find({ status: 'scheduled', startsAt: { $lte: now }, endsAt: { $gt: now } });
  const busy = new Set((await Promotion.find({ status: 'active' }).select('+snapshot').lean()).flatMap((p) => (p.snapshot || []).map((s) => String(s.product))));
  for (const promo of due) {
    const or = [];
    if (promo.categories?.length) or.push({ categoryPath: { $in: promo.categories } });
    if (promo.brands?.length) or.push({ brand: { $in: promo.brands } });
    if (promo.products?.length) or.push({ _id: { $in: promo.products } });
    // eslint-disable-next-line no-await-in-loop
    const products = await Product.find({ status: 'active', deletedAt: null, $or: or }).limit(5000);
    const snapshot = [];
    for (const product of products) {
      if (busy.has(String(product._id))) continue; // never stack two campaigns on one product
      const oldMin = product.price;
      for (const v of product.variants) {
        snapshot.push({ product: product._id, sku: v.sku, price: v.price });
        v.compareAtPrice = Math.max(v.compareAtPrice || v.price, v.price);
        v.price = Math.max(100, Math.floor((v.price * (100 - promo.discountPercent)) / 100));
      }
      // eslint-disable-next-line no-await-in-loop
      await product.save();
      busy.add(String(product._id));
      bus.emitSafe(EVENTS.PRICE_CHANGED, { productId: product._id, oldPrice: oldMin, newPrice: product.price });
    }
    promo.snapshot = snapshot;
    promo.affectedProducts = new Set(snapshot.map((s) => String(s.product))).size;
    promo.status = 'active';
    // eslint-disable-next-line no-await-in-loop
    await promo.save();
  }
  const ended = await Promotion.find({ status: 'active', endsAt: { $lte: now } });
  for (const promo of ended) {
    // eslint-disable-next-line no-await-in-loop
    await restore(promo);
    promo.status = 'ended';
    // eslint-disable-next-line no-await-in-loop
    await promo.save();
  }
  if (due.length || ended.length) await invalidateCaches();
  return { activated: due.length, ended: ended.length };
}

module.exports = { list, create, update, cancel, activateDue };
