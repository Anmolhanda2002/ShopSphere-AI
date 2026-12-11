'use strict';
const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const ApiError = require('../utils/ApiError');
const { percentOf } = require('../utils/money');
const { buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/text');

const NON_COUNTING = ['cancelled', 'payment_failed'];

/**
 * Evaluates a coupon against server-priced cart lines. Lines: [{ product, unitPrice, quantity, categoryPath, brand }].
 * Returns { valid, discount, message, eligibleSubtotal, allocations } — never trusts client prices.
 */
async function evaluate(coupon, { lines, userId, now = new Date() }) {
  const fail = (message) => ({ valid: false, discount: 0, message, allocations: [] });
  if (!coupon) return fail('Coupon not found');
  if (!coupon.isActive) return fail('This coupon is not active');
  if (coupon.startsAt && coupon.startsAt > now) return fail('This coupon is not active yet');
  if (coupon.expiresAt && coupon.expiresAt < now) return fail('This coupon has expired');
  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) return fail('This coupon has reached its usage limit');
  if (coupon.firstOrderOnly || coupon.perUserLimit) {
    if (!userId) return fail('Please sign in to use this coupon');
    if (coupon.firstOrderOnly) {
      const prior = await Order.exists({ user: userId, status: { $nin: NON_COUNTING } });
      if (prior) return fail('This coupon is valid on your first order only');
    }
    if (coupon.perUserLimit) {
      const used = await Order.countDocuments({ user: userId, 'coupon.code': coupon.code, status: { $nin: NON_COUNTING } });
      if (used >= coupon.perUserLimit) return fail('You have already used this coupon');
    }
  }
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  if (subtotal < (coupon.minOrderAmount || 0)) return fail(`Add items worth ₹${Math.ceil((coupon.minOrderAmount - subtotal) / 100)} more to use this coupon`);

  const cats = (coupon.applicableCategories || []).map(String);
  const prods = (coupon.applicableProducts || []).map(String);
  const brands = (coupon.applicableBrands || []).map(String);
  const restricted = cats.length || prods.length || brands.length;
  const eligible = lines.filter((l) => !restricted
    || prods.includes(String(l.product))
    || brands.includes(String(l.brand))
    || (l.categoryPath || []).some((c) => cats.includes(String(c))));
  const eligibleSubtotal = eligible.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  if (!eligibleSubtotal) return fail('This coupon does not apply to the items in your cart');

  let discount = coupon.type === 'percentage' ? percentOf(eligibleSubtotal, coupon.value) : Math.min(coupon.value, eligibleSubtotal);
  if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.max(0, Math.min(discount, eligibleSubtotal));

  // Allocate discount across eligible lines proportionally (integer paise; remainder to the last line).
  const allocations = [];
  let allocated = 0;
  eligible.forEach((l, i) => {
    const lineTotal = l.unitPrice * l.quantity;
    const share = i === eligible.length - 1 ? discount - allocated : Math.floor((discount * lineTotal) / eligibleSubtotal);
    allocated += share;
    allocations.push({ variantSku: l.variantSku, amount: share });
  });
  return { valid: true, discount, message: `Coupon ${coupon.code} applied`, eligibleSubtotal, allocations };
}

async function findByCode(code) {
  return Coupon.findOne({ code: String(code || '').toUpperCase().trim() }).lean();
}

/** Atomically consumes one use; fails if the global usage limit was reached concurrently. */
async function consume(code) {
  const res = await Coupon.updateOne(
    { code, $or: [{ usageLimit: null }, { usageLimit: { $exists: false } }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }] },
    { $inc: { usedCount: 1 } },
  );
  if (res.modifiedCount !== 1) throw ApiError.conflict('This coupon has just reached its usage limit');
}

async function unconsume(code) {
  await Coupon.updateOne({ code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
}

async function listPublic() {
  const now = new Date();
  return Coupon.find({ isActive: true, isPublic: true, startsAt: { $lte: now }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] })
    .select('code description type value maxDiscount minOrderAmount firstOrderOnly expiresAt').sort({ createdAt: -1 }).limit(20).lean();
}

// ---- admin ----
async function adminList({ q, status, page = 1, limit = 25 }) {
  const filter = {};
  if (q) filter.code = new RegExp(escapeRegex(q), 'i');
  const now = new Date();
  if (status === 'active') Object.assign(filter, { isActive: true, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });
  if (status === 'expired') filter.expiresAt = { $lte: now };
  if (status === 'inactive') filter.isActive = false;
  const [items, total] = await Promise.all([Coupon.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Coupon.countDocuments(filter)]);
  return { items, pagination: buildPagination(page, limit, total) };
}

function validateShape(data) {
  if (data.type === 'percentage' && (data.value <= 0 || data.value > 100)) throw ApiError.badRequest('Percentage value must be between 1 and 100');
  if (data.expiresAt && data.startsAt && new Date(data.expiresAt) <= new Date(data.startsAt)) throw ApiError.badRequest('Expiry must be after start date');
}

async function create(data, actor) {
  validateShape(data);
  return Coupon.create({ ...data, code: data.code.toUpperCase(), createdBy: actor?._id });
}

async function update(id, data) {
  const c = await Coupon.findById(id);
  if (!c) throw ApiError.notFound('Coupon not found');
  validateShape({ ...c.toObject(), ...data });
  Object.assign(c, data);
  if (data.code) c.code = data.code.toUpperCase();
  await c.save();
  return c;
}

async function remove(id) {
  const c = await Coupon.findById(id);
  if (!c) throw ApiError.notFound('Coupon not found');
  if (c.usedCount > 0) { c.isActive = false; await c.save(); return { deactivated: true }; }
  await c.deleteOne();
  return { deleted: true };
}

module.exports = { evaluate, findByCode, consume, unconsume, listPublic, adminList, create, update, remove };
