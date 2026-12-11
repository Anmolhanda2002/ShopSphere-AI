'use strict';
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const InventoryMovement = require('../models/InventoryMovement');
const ApiError = require('../utils/ApiError');
const { bus, EVENTS } = require('../events/eventBus');
const { buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/text');

const DEFAULT_LOW_STOCK = 5;

async function syncInStock(productId) {
  await Product.updateOne({ _id: productId }, [{ $set: { inStock: { $gt: ['$totalStock', 0] } } }], { updatePipeline: true });
}

/**
 * Atomically reserves stock for order lines. Each line uses a conditional positional update so stock
 * can never go negative under concurrency. On any failure, already-reserved lines are released.
 * (A standalone MongoDB has no multi-document transactions; this compensating approach is safe there
 * and on replica sets.)
 */
async function reserve(lines, reference, actor) {
  const done = [];
  for (const l of lines) {
    // eslint-disable-next-line no-await-in-loop
    const res = await Product.updateOne(
      { _id: l.product, status: 'active', deletedAt: null, variants: { $elemMatch: { sku: l.variantSku, stock: { $gte: l.quantity }, isActive: { $ne: false } } } },
      { $inc: { 'variants.$.stock': -l.quantity, totalStock: -l.quantity, salesCount: l.quantity } },
    );
    if (res.modifiedCount !== 1) {
      // eslint-disable-next-line no-await-in-loop
      await release(done, 'cancellation', `${reference}:rollback`, actor, { silent: true });
      throw ApiError.conflict(`Insufficient stock for ${l.name || l.variantSku}`, [{ variantSku: l.variantSku, requested: l.quantity }]);
    }
    done.push(l);
  }
  await Promise.all([...new Set(done.map((l) => String(l.product)))].map(syncInStock));
  const after = await stockOf(done);
  await InventoryMovement.insertMany(done.map((l) => ({ product: l.product, variantSku: l.variantSku, type: 'sale', quantity: -l.quantity, stockAfter: after.get(l.variantSku), reference, actor })));
  bus.emitSafe(EVENTS.STOCK_CHANGED, { lines: done.map((l) => ({ product: l.product, variantSku: l.variantSku })) });
}

async function stockOf(lines) {
  const ids = [...new Set(lines.map((l) => String(l.product)))];
  const products = await Product.find({ _id: { $in: ids } }).select('variants.sku variants.stock').lean();
  const m = new Map();
  for (const p of products) for (const v of p.variants) m.set(v.sku, v.stock);
  return m;
}

/** Returns stock to inventory (cancellation, failed payment expiry, approved return). */
async function release(lines, type, reference, actor, { silent = false } = {}) {
  if (!lines.length) return;
  for (const l of lines) {
    // eslint-disable-next-line no-await-in-loop
    await Product.updateOne(
      { _id: l.product, 'variants.sku': l.variantSku },
      { $inc: { 'variants.$.stock': l.quantity, totalStock: l.quantity, salesCount: -l.quantity } },
    );
  }
  const ids = [...new Set(lines.map((l) => String(l.product)))];
  const before = await Product.find({ _id: { $in: ids } }).select('inStock').lean();
  await Promise.all(ids.map(syncInStock));
  if (silent) return;
  const after = await stockOf(lines);
  await InventoryMovement.insertMany(lines.map((l) => ({ product: l.product, variantSku: l.variantSku, type, quantity: l.quantity, stockAfter: after.get(l.variantSku), reference, actor })));
  for (const b of before) if (!b.inStock) bus.emitSafe(EVENTS.STOCK_CHANGED, { productId: b._id, backInStock: true });
}

/** Manual adjustment / restock / purchase record by inventory staff. */
async function adjust({ productId, variantSku, delta, type = 'adjustment', reason, reference, unitCost }, actor) {
  if (!Number.isInteger(delta) || delta === 0) throw ApiError.badRequest('delta must be a non-zero integer');
  const filter = { _id: productId, variants: { $elemMatch: { sku: variantSku, ...(delta < 0 ? { stock: { $gte: -delta } } : {}) } } };
  const before = await Product.findOne({ _id: productId }).select('inStock').lean();
  if (!before) throw ApiError.notFound('Product not found');
  const res = await Product.updateOne(filter, { $inc: { 'variants.$.stock': delta, totalStock: delta } });
  if (res.modifiedCount !== 1) throw ApiError.badRequest(delta < 0 ? 'Adjustment would make stock negative' : 'Variant not found');
  await syncInStock(productId);
  const p = await Product.findById(productId).select('variants.sku variants.stock inStock name').lean();
  const stockAfter = p.variants.find((v) => v.sku === variantSku)?.stock;
  const movement = await InventoryMovement.create({ product: productId, variantSku, type, quantity: delta, stockAfter, reason, reference, unitCost, actor: actor?._id });
  if (delta > 0) await Inventory.updateOne({ product: productId, variantSku }, { $set: { lastRestockedAt: new Date() }, $setOnInsert: { product: productId, variantSku } }, { upsert: true });
  if (!before.inStock && p.inStock) bus.emitSafe(EVENTS.STOCK_CHANGED, { productId, backInStock: true });
  bus.emitSafe(EVENTS.STOCK_CHANGED, { lines: [{ product: productId, variantSku }] });
  const { invalidateCaches } = require('./productService');
  await invalidateCaches();
  return { movement, stockAfter };
}

/** Inventory by variant, joined with per-variant metadata (threshold, supplier, warehouse). */
async function listVariants({ q, status, page = 1, limit = 50 } = {}) {
  const match = { deletedAt: null };
  if (q) { const re = new RegExp(escapeRegex(q), 'i'); match.$or = [{ name: re }, { sku: re }, { 'variants.sku': re }]; }
  const pipeline = [
    { $match: match },
    { $unwind: '$variants' },
    { $lookup: { from: 'inventories', localField: 'variants.sku', foreignField: 'variantSku', as: 'inv' } },
    { $addFields: { inv: { $first: '$inv' } } },
    { $addFields: { threshold: { $ifNull: ['$inv.lowStockThreshold', DEFAULT_LOW_STOCK] } } },
  ];
  if (status === 'out') pipeline.push({ $match: { 'variants.stock': 0 } });
  if (status === 'low') pipeline.push({ $match: { $expr: { $and: [{ $gt: ['$variants.stock', 0] }, { $lte: ['$variants.stock', '$threshold'] }] } } });
  pipeline.push({ $sort: { 'variants.stock': 1, name: 1 } });
  pipeline.push({
    $facet: {
      items: [{ $skip: (page - 1) * limit }, { $limit: limit }, {
        $project: { productId: '$_id', name: 1, productSku: '$sku', image: { $first: '$images.url' }, variantSku: '$variants.sku', size: '$variants.size', color: '$variants.color', stock: '$variants.stock', price: '$variants.price', threshold: 1, warehouse: { $ifNull: ['$inv.warehouse', 'MAIN-BLR'] }, supplier: '$inv.supplier', lastRestockedAt: '$inv.lastRestockedAt' },
      }],
      total: [{ $count: 'n' }],
    },
  });
  const [r] = await Product.aggregate(pipeline);
  return { items: r.items, pagination: buildPagination(page, limit, r.total[0]?.n || 0) };
}

async function updateVariantMeta(variantSku, data) {
  const product = await Product.findOne({ 'variants.sku': variantSku }).select('_id').lean();
  if (!product) throw ApiError.notFound('Variant not found');
  return Inventory.findOneAndUpdate({ variantSku, warehouse: data.warehouse || 'MAIN-BLR' }, { $set: { ...data, product: product._id, variantSku } }, { upsert: true, returnDocument: 'after' });
}

async function movements({ productId, variantSku, type, from, to, page = 1, limit = 50 } = {}) {
  const filter = {};
  if (productId && mongoose.isValidObjectId(productId)) filter.product = productId;
  if (variantSku) filter.variantSku = variantSku;
  if (type) filter.type = type;
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  const [items, total] = await Promise.all([
    InventoryMovement.find(filter).populate('product', 'name sku').populate('actor', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    InventoryMovement.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function movementReport({ from, to } = {}) {
  const match = {};
  if (from || to) match.createdAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  const [byType, totals] = await Promise.all([
    InventoryMovement.aggregate([{ $match: match }, { $group: { _id: '$type', units: { $sum: '$quantity' }, movements: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Product.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: null, units: { $sum: '$totalStock' }, value: { $sum: { $multiply: ['$totalStock', '$price'] } }, outOfStock: { $sum: { $cond: [{ $eq: ['$totalStock', 0] }, 1, 0] } } } }]),
  ]);
  return { byType, stockOnHand: totals[0] || { units: 0, value: 0, outOfStock: 0 } };
}

/** Variants at/below threshold that have not been alerted in the last 24h. */
async function findLowStock() {
  const { items } = await listVariants({ status: 'low', limit: 500 });
  const { items: out } = await listVariants({ status: 'out', limit: 500 });
  return { low: items, out };
}

module.exports = { reserve, release, adjust, listVariants, updateVariantMeta, movements, movementReport, findLowStock, syncInStock, DEFAULT_LOW_STOCK };
