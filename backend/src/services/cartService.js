'use strict';
const mongoose = require('mongoose');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const Category = require('../models/Category');
const ApiError = require('../utils/ApiError');
const pricing = require('./pricingService');
const couponService = require('./couponService');

const MAX_QTY_PER_LINE = 10;
const GUEST_CART_TTL_DAYS = 30;

function ownerFilter({ userId, guestId }) {
  if (userId) return { user: userId };
  if (guestId) return { guestId };
  throw ApiError.badRequest('A signed-in user or X-Guest-Id header is required for the cart');
}

async function getOrCreate(owner) {
  const filter = ownerFilter(owner);
  let cart = await Cart.findOne(filter);
  if (!cart) {
    try {
      cart = await Cart.create({ ...filter, items: [], expiresAt: owner.userId ? undefined : new Date(Date.now() + GUEST_CART_TTL_DAYS * 86400000) });
    } catch (e) {
      if (e.code === 11000) cart = await Cart.findOne(filter); else throw e;
    }
  }
  return cart;
}

/**
 * Builds the cart view with LIVE prices and stock. Lines whose product became unavailable or whose
 * quantity exceeds stock are flagged (and excluded from totals / checkout).
 */
async function buildView(cart, { userId, shippingMethod, paymentMethod } = {}) {
  const ids = [...new Set(cart.items.map((i) => String(i.product)))];
  const products = await Product.find({ _id: { $in: ids } })
    .select('name slug images brand brandName category categoryPath variants status deletedAt returnPolicyDays').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const categoryIds = [...new Set(products.map((p) => String(p.category)))];
  const cats = await Category.find({ _id: { $in: categoryIds } }).select('taxRateBp').lean();
  const taxBy = new Map(cats.map((c) => [String(c._id), c.taxRateBp ?? 1800]));

  const items = [];
  const issues = [];
  for (const item of cart.items) {
    const p = byId.get(String(item.product));
    const v = p?.variants.find((x) => x.sku === item.variantSku);
    const base = { _id: item._id, productId: item.product, variantSku: item.variantSku, quantity: item.quantity };
    if (!p || p.status !== 'active' || p.deletedAt || !v || v.isActive === false) {
      items.push({ ...base, name: p?.name || 'Unavailable product', available: false, issue: 'unavailable' });
      issues.push({ itemId: item._id, type: 'unavailable', message: `${p?.name || 'A product'} is no longer available` });
      continue;
    }
    const line = {
      ...base,
      name: p.name, slug: p.slug, image: v.image || p.images?.[0]?.url, brandName: p.brandName, size: v.size, color: v.color,
      unitPrice: v.price, compareAtPrice: v.compareAtPrice, stock: v.stock, available: v.stock > 0,
      maxQuantity: Math.min(MAX_QTY_PER_LINE, v.stock),
      priceChanged: item.addedPrice != null && item.addedPrice !== v.price ? { from: item.addedPrice, to: v.price } : null,
      variants: p.variants.filter((x) => x.isActive !== false).map((x) => ({ sku: x.sku, size: x.size, color: x.color, stock: x.stock, price: x.price })),
      // internal fields used for coupon eligibility & tax
      product: p._id, brand: p.brand, categoryPath: p.categoryPath, category: p.category, taxRateBp: taxBy.get(String(p.category)) ?? 1800,
      returnPolicyDays: p.returnPolicyDays,
    };
    if (v.stock === 0) { line.issue = 'out_of_stock'; issues.push({ itemId: item._id, type: 'out_of_stock', message: `${p.name} is out of stock` }); }
    else if (item.quantity > v.stock) { line.issue = 'insufficient_stock'; issues.push({ itemId: item._id, type: 'insufficient_stock', message: `Only ${v.stock} left of ${p.name}` }); }
    if (line.priceChanged) issues.push({ itemId: item._id, type: 'price_changed', message: `Price of ${p.name} changed`, severity: 'info' });
    items.push(line);
  }
  const purchasable = items.filter((i) => i.available && !i.issue);
  const priced = await pricing.computeTotals(purchasable, { couponCode: cart.couponCode, userId, shippingMethod, paymentMethod });
  const pricedBySku = new Map(priced.lines.map((l) => [l.variantSku, l]));
  const publicItems = items.map((i) => {
    const { product, brand, categoryPath, category, ...rest } = i;
    const pl = pricedBySku.get(i.variantSku);
    return pl ? { ...rest, lineTotal: pl.lineTotal, discountShare: pl.discountShare } : rest;
  });
  return {
    _id: cart._id,
    items: publicItems,
    couponCode: cart.couponCode || null,
    coupon: priced.coupon,
    totals: priced.totals,
    issues,
    canCheckout: purchasable.length > 0 && !issues.some((x) => x.type !== 'price_changed'),
    _pricedLines: priced.lines, // stripped by controller; used by checkout
  };
}

async function getView(owner, opts) {
  const cart = await getOrCreate(owner);
  return buildView(cart, { userId: owner.userId, ...opts });
}

async function loadVariant(productId, variantSku) {
  if (!mongoose.isValidObjectId(productId)) throw ApiError.badRequest('Invalid product id');
  const p = await Product.findOne({ _id: productId, status: 'active', deletedAt: null }).select('name variants').lean();
  if (!p) throw ApiError.notFound('Product not available');
  let v;
  if (variantSku) v = p.variants.find((x) => x.sku === String(variantSku).toUpperCase() && x.isActive !== false);
  else {
    const active = p.variants.filter((x) => x.isActive !== false);
    if (active.length === 1) [v] = active;
    else throw ApiError.badRequest('Please select a variant (size/colour) for this product', { requiresVariant: true, variants: active.map((x) => ({ sku: x.sku, size: x.size, color: x.color, stock: x.stock })) });
  }
  if (!v) throw ApiError.badRequest('Selected variant does not exist');
  return { p, v };
}

async function addItem(owner, { productId, variantSku, quantity = 1 }) {
  const { p, v } = await loadVariant(productId, variantSku);
  const cart = await getOrCreate(owner);
  const existing = cart.items.find((i) => i.variantSku === v.sku);
  const newQty = (existing?.quantity || 0) + quantity;
  if (v.stock <= 0) throw ApiError.conflict(`${p.name} is out of stock`);
  if (newQty > v.stock) throw ApiError.conflict(`Only ${v.stock} units of ${p.name} available`);
  if (newQty > MAX_QTY_PER_LINE) throw ApiError.badRequest(`You can buy at most ${MAX_QTY_PER_LINE} units of an item`);
  if (existing) { existing.quantity = newQty; existing.addedPrice = v.price; } else cart.items.push({ product: p._id, variantSku: v.sku, quantity, addedPrice: v.price });
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

async function updateItem(owner, itemId, { quantity, variantSku }) {
  const cart = await getOrCreate(owner);
  const item = cart.items.id(itemId);
  if (!item) throw ApiError.notFound('Cart item not found');
  if (variantSku && variantSku.toUpperCase() !== item.variantSku) {
    const { v } = await loadVariant(item.product, variantSku);
    const clash = cart.items.find((i) => i.variantSku === v.sku);
    const qty = (quantity ?? item.quantity) + (clash ? clash.quantity : 0);
    if (qty > v.stock) throw ApiError.conflict(`Only ${v.stock} units available in that variant`);
    if (clash) clash.deleteOne();
    item.variantSku = v.sku;
    item.addedPrice = v.price;
    item.quantity = Math.min(qty, MAX_QTY_PER_LINE);
  } else if (quantity !== undefined) {
    const { v } = await loadVariant(item.product, item.variantSku);
    if (quantity > v.stock) throw ApiError.conflict(`Only ${v.stock} units available`);
    if (quantity > MAX_QTY_PER_LINE) throw ApiError.badRequest(`Maximum ${MAX_QTY_PER_LINE} per item`);
    item.quantity = quantity;
  }
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

async function removeItem(owner, itemId) {
  const cart = await getOrCreate(owner);
  const item = cart.items.id(itemId);
  if (!item) throw ApiError.notFound('Cart item not found');
  item.deleteOne();
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

async function clear(owner) {
  const cart = await getOrCreate(owner);
  cart.items = [];
  cart.couponCode = undefined;
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

async function applyCoupon(owner, code) {
  const cart = await getOrCreate(owner);
  const doc = await couponService.findByCode(code);
  if (!doc) throw ApiError.badRequest('Invalid coupon code');
  const view = await buildView(cart, { userId: owner.userId });
  const r = await couponService.evaluate(doc, { lines: view._pricedLines, userId: owner.userId });
  if (!r.valid) throw ApiError.badRequest(r.message);
  cart.couponCode = doc.code;
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

async function removeCoupon(owner) {
  const cart = await getOrCreate(owner);
  cart.couponCode = undefined;
  await cart.save();
  return buildView(cart, { userId: owner.userId });
}

/** Merges a guest cart into the user's cart after login (quantities capped by stock & per-line max). */
async function mergeGuestCart(userId, guestId) {
  if (!guestId) return;
  const guest = await Cart.findOne({ guestId });
  if (!guest || !guest.items.length) return;
  const cart = await getOrCreate({ userId });
  const products = await Product.find({ _id: { $in: guest.items.map((i) => i.product) } }).select('variants').lean();
  const stock = new Map(products.flatMap((p) => p.variants.map((v) => [v.sku, v.stock])));
  for (const gi of guest.items) {
    const existing = cart.items.find((i) => i.variantSku === gi.variantSku);
    const max = Math.min(MAX_QTY_PER_LINE, stock.get(gi.variantSku) ?? 0);
    if (max <= 0) continue;
    if (existing) existing.quantity = Math.min(max, Math.max(existing.quantity, gi.quantity)); // same item in both carts: keep the larger quantity
    else cart.items.push({ product: gi.product, variantSku: gi.variantSku, quantity: Math.min(max, gi.quantity), addedPrice: gi.addedPrice });
  }
  if (!cart.couponCode && guest.couponCode) cart.couponCode = guest.couponCode;
  await cart.save();
  await guest.deleteOne();
}

module.exports = { getOrCreate, buildView, getView, addItem, updateItem, removeItem, clear, applyCoupon, removeCoupon, mergeGuestCart, MAX_QTY_PER_LINE };
