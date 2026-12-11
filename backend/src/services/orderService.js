'use strict';
const mongoose = require('mongoose');
const { stringify } = require('csv-stringify/sync');
const env = require('../config/env');
const Order = require('../models/Order');
const Address = require('../models/Address');
const User = require('../models/User');
const ReturnRequest = require('../models/ReturnRequest');
const Refund = require('../models/Refund');
const ApiError = require('../utils/ApiError');
const cartService = require('./cartService');
const couponService = require('./couponService');
const inventoryService = require('./inventoryService');
const shipping = require('../integrations/shipping/shippingService');
const { bus, EVENTS } = require('../events/eventBus');
const { ORDER_TRANSITIONS, CUSTOMER_CANCELLABLE, RETURN_WINDOW_DAYS, ORDER_STATUS } = require('../constants');
const { buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/text');
const { sha256, randomToken, safeEqual } = require('../utils/crypto');

const MAX_COD_TOTAL = 5000000; // ₹50,000

function generateOrderNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear().toString().slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `SS${ymd}${randomToken(3).toUpperCase()}`;
}

function pushStatus(order, status, { actor, actorType = 'system', reason } = {}) {
  order.status = status;
  order.statusHistory.push({ status, at: new Date(), actor: actor?._id || actor, actorType, reason });
}

function linesOf(order) {
  return order.items.map((i) => ({ product: i.product, variantSku: i.variantSku, quantity: i.quantity, name: i.name }));
}

async function resolveAddress({ userId, addressId, address }) {
  if (addressId) {
    if (!userId) throw ApiError.badRequest('Sign in to use a saved address');
    const a = await Address.findOne({ _id: addressId, user: userId }).lean();
    if (!a) throw ApiError.notFound('Address not found');
    const { fullName, phone, line1, line2, landmark, city, state, postalCode, country } = a;
    return { fullName, phone, line1, line2, landmark, city, state, postalCode, country };
  }
  if (!address) throw ApiError.badRequest('Shipping address is required');
  return address;
}

/** Validates the cart for checkout and returns the server-computed summary (no side effects). */
async function validateCheckout(owner, { shippingMethod = 'standard', paymentMethod = 'online', postalCode } = {}) {
  const view = await cartService.getView(owner, { shippingMethod, paymentMethod });
  const problems = [];
  if (!view.items.length) problems.push('Your cart is empty');
  problems.push(...view.issues.filter((i) => i.type !== 'price_changed').map((i) => i.message));
  if (view.coupon && !view.coupon.valid) problems.push(view.coupon.message);
  if (paymentMethod === 'cod' && !env.COD_ENABLED) problems.push('Cash on Delivery is currently unavailable');
  if (paymentMethod === 'cod' && view.totals.total > MAX_COD_TOTAL) problems.push('Cash on Delivery is available for orders up to ₹50,000');
  const { _pricedLines, ...publicView } = view;
  return {
    valid: problems.length === 0,
    problems,
    cart: publicView,
    shippingMethods: shipping.listMethods().map((m) => ({ ...m, estimate: shipping.estimate(m.id, postalCode) })),
    paymentMethods: [{ id: 'online', label: 'UPI / Card / Netbanking', enabled: true }, { id: 'cod', label: 'Cash on Delivery', enabled: env.COD_ENABLED }],
    _pricedLines,
  };
}

/**
 * Creates an order from the server-side cart. Totals are recomputed here; the client never sends prices.
 * Idempotent per (user, Idempotency-Key). Stock is reserved atomically before the order is written.
 */
async function createOrder(owner, input) {
  const { idempotencyKey, shippingMethod = 'standard', paymentMethod, guestEmail } = input;
  if (!owner.userId && !guestEmail) throw ApiError.badRequest('Email is required for guest checkout');
  if (idempotencyKey && owner.userId) {
    const existing = await Order.findOne({ user: owner.userId, idempotencyKey }).lean();
    if (existing) return { order: existing, duplicate: true };
  }
  const check = await validateCheckout(owner, { shippingMethod, paymentMethod });
  if (!check.valid) throw ApiError.unprocessable('Your cart needs attention before checkout', check.problems);
  const shippingAddress = await resolveAddress({ userId: owner.userId, addressId: input.addressId, address: input.address });
  const lines = check._pricedLines;
  const { totals, coupon } = check.cart;
  const orderNumber = generateOrderNumber();

  await inventoryService.reserve(lines, orderNumber, owner.userId);
  let couponConsumed = false;
  try {
    if (coupon?.valid) { await couponService.consume(coupon.code); couponConsumed = true; }
    const method = shipping.listMethods().find((m) => m.id === shippingMethod) || shipping.listMethods()[0];
    const est = shipping.estimate(method.id, shippingAddress.postalCode);
    const guestToken = owner.userId ? null : randomToken(16);
    const order = new Order({
      orderNumber,
      user: owner.userId,
      guestEmail: owner.userId ? undefined : guestEmail,
      guestToken: guestToken ? sha256(guestToken) : undefined,
      idempotencyKey: owner.userId ? idempotencyKey : undefined,
      items: lines.map((l) => ({
        product: l.product, name: l.name, slug: l.slug, image: l.image, brandName: l.brandName, category: l.category, variantSku: l.variantSku,
        size: l.size, color: l.color, quantity: l.quantity, unitPrice: l.unitPrice, compareAtPrice: l.compareAtPrice, lineTotal: l.lineTotal,
        discountShare: l.discountShare, taxRateBp: l.taxRateBp, taxAmount: l.taxAmount, returnPolicyDays: l.returnPolicyDays,
      })),
      shippingAddress,
      shippingMethod: { id: method.id, label: method.label, minDays: est.minDays, maxDays: est.maxDays },
      pricing: { subtotal: totals.subtotal, discount: totals.discount, shipping: totals.shipping, codFee: totals.codFee, tax: totals.tax, total: totals.total, currency: 'INR' },
      coupon: coupon?.valid ? { code: coupon.code, discount: coupon.discount } : undefined,
      paymentMethod,
      paymentStatus: paymentMethod === 'cod' ? 'cod_pending' : 'pending',
      stockReserved: true,
      tracking: { estimatedDelivery: est.maxDate },
    });
    pushStatus(order, ORDER_STATUS.PENDING, { actor: owner.userId, actorType: owner.userId ? 'customer' : 'system', reason: 'Order placed' });
    if (paymentMethod === 'cod') pushStatus(order, ORDER_STATUS.CONFIRMED, { actorType: 'system', reason: 'Cash on Delivery order confirmed' });
    await order.save();
    await cartService.clear(owner);
    if (paymentMethod === 'cod' && owner.userId) await User.updateOne({ _id: owner.userId }, { $inc: { orderCount: 1, totalSpent: order.pricing.total } });
    bus.emitSafe(EVENTS.ORDER_CREATED, { orderId: order._id });
    if (paymentMethod === 'cod') bus.emitSafe(EVENTS.ORDER_STATUS_CHANGED, { orderId: order._id, status: 'confirmed' });
    return { order: order.toObject(), guestToken, duplicate: false };
  } catch (err) {
    await inventoryService.release(lines, 'cancellation', `${orderNumber}:failed`, owner.userId, { silent: true });
    if (couponConsumed) await couponService.unconsume(coupon.code);
    if (err.code === 11000 && idempotencyKey) {
      const existing = await Order.findOne({ user: owner.userId, idempotencyKey }).lean();
      if (existing) return { order: existing, duplicate: true };
    }
    throw err;
  }
}

/** Ownership-enforced order lookup by id or order number. Guests must present their order token. */
async function getOwned(requester, idOrNumber, guestToken) {
  const q = mongoose.isValidObjectId(idOrNumber) ? { _id: idOrNumber } : { orderNumber: String(idOrNumber).toUpperCase() };
  const order = await Order.findOne(q).select('+guestToken');
  if (!order) throw ApiError.notFound('Order not found');
  if (order.user) {
    if (!requester.userId || String(order.user) !== String(requester.userId)) throw ApiError.notFound('Order not found');
  } else if (!guestToken || !order.guestToken || !safeEqual(order.guestToken, sha256(guestToken))) {
    throw ApiError.notFound('Order not found');
  }
  return order;
}

const strip = (order) => { const o = order.toObject ? order.toObject() : { ...order }; delete o.guestToken; delete o.idempotencyKey; return o; };

async function listForUser(userId, { page = 1, limit = 10, status } = {}) {
  const filter = { user: userId };
  if (status) filter.status = status;
  const [items, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select('-idempotencyKey').lean(),
    Order.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function getForRequester(requester, id, guestToken) {
  const order = await getOwned(requester, id, guestToken);
  const [returns, refunds] = await Promise.all([
    ReturnRequest.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    Refund.find({ order: order._id }).select('amount status method createdAt providerRefundId').sort({ createdAt: -1 }).lean(),
  ]);
  return { ...strip(order), returns, refunds };
}

const TIMELINE = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered'];

async function tracking(requester, id, guestToken) {
  const order = await getOwned(requester, id, guestToken);
  const reached = new Map(order.statusHistory.map((h) => [h.status, h.at]));
  const steps = TIMELINE.map((s) => ({ status: s, completed: reached.has(s), at: reached.get(s) || null }));
  const terminal = ['cancelled', 'return_requested', 'returned', 'refund_initiated', 'refunded', 'payment_failed'].includes(order.status);
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    steps,
    exception: terminal ? { status: order.status, at: reached.get(order.status) } : null,
    history: order.statusHistory.map((h) => ({ status: h.status, at: h.at, reason: h.reason })),
    tracking: order.tracking,
    estimatedDelivery: order.tracking?.estimatedDelivery,
    shippingAddress: { city: order.shippingAddress.city, state: order.shippingAddress.state, postalCode: order.shippingAddress.postalCode },
  };
}

/** Status transition with validation, history (actor/time/reason) and side effects. */
async function transition(order, to, { actor, actorType = 'staff', reason, force = false } = {}) {
  const allowed = ORDER_TRANSITIONS[order.status] || [];
  if (!force && !allowed.includes(to)) throw ApiError.badRequest(`Cannot change status from ${order.status} to ${to}`);
  const from = order.status;
  pushStatus(order, to, { actor, actorType, reason });
  if (to === 'delivered') { order.deliveredAt = new Date(); if (order.paymentMethod === 'cod') order.paymentStatus = 'paid'; }
  if (to === 'cancelled') {
    order.cancelReason = reason;
    if (order.stockReserved) { await inventoryService.release(linesOf(order), 'cancellation', order.orderNumber, actor?._id); order.stockReserved = false; }
    if (order.coupon?.code) await couponService.unconsume(order.coupon.code);
    // Customer stats: uncollected COD is reversed here; paid orders are reversed by the refund itself.
    if (order.user && order.paymentMethod === 'cod' && order.paymentStatus !== 'paid') await User.updateOne({ _id: order.user }, { $inc: { orderCount: -1, totalSpent: -order.pricing.total } });
    else if (order.user && order.paymentStatus === 'paid') await User.updateOne({ _id: order.user }, { $inc: { orderCount: -1 } });
  }
  await order.save();
  bus.emitSafe(EVENTS.ORDER_STATUS_CHANGED, { orderId: order._id, from, status: to, reason });
  return order;
}

async function cancelByCustomer(requester, id, reason, guestToken) {
  const order = await getOwned(requester, id, guestToken);
  if (!CUSTOMER_CANCELLABLE.includes(order.status)) throw ApiError.badRequest(`Orders that are ${order.status.replace(/_/g, ' ')} can no longer be cancelled`);
  const wasPaid = order.paymentStatus === 'paid';
  await transition(order, 'cancelled', { actor: requester.userId, actorType: 'customer', reason: reason || 'Cancelled by customer', force: true });
  if (wasPaid) {
    const paymentService = require('./paymentService');
    await paymentService.refundOrder(order, { amount: order.pricing.total, reason: 'Order cancelled by customer', actor: null });
  }
  return strip(await Order.findById(order._id));
}

async function requestReturn(requester, id, { reason, comment, items, images }) {
  const order = await getOwned(requester, id);
  if (order.status !== 'delivered') throw ApiError.badRequest('Only delivered orders can be returned');
  const windowDays = Math.min(...order.items.map((i) => i.returnPolicyDays ?? RETURN_WINDOW_DAYS));
  if (!windowDays) throw ApiError.badRequest('Items in this order are not returnable');
  const deadline = new Date((order.deliveredAt || order.updatedAt).getTime() + windowDays * 86400000);
  if (new Date() > deadline) throw ApiError.badRequest(`The return window (${windowDays} days) for this order has closed`);
  const existing = await ReturnRequest.exists({ order: order._id, status: { $in: ['requested', 'approved', 'received'] } });
  if (existing) throw ApiError.conflict('A return request already exists for this order');
  const selected = items?.length ? items : order.items.map((i) => ({ variantSku: i.variantSku, quantity: i.quantity }));
  let refundAmount = 0;
  for (const s of selected) {
    const line = order.items.find((i) => i.variantSku === s.variantSku);
    if (!line || s.quantity < 1 || s.quantity > line.quantity) throw ApiError.badRequest(`Invalid return item ${s.variantSku}`);
    refundAmount += Math.round(((line.lineTotal - (line.discountShare || 0)) * s.quantity) / line.quantity);
  }
  const allItems = selected.length === order.items.length && selected.every((s) => order.items.find((i) => i.variantSku === s.variantSku).quantity === s.quantity);
  if (allItems) refundAmount += order.pricing.shipping;
  const rr = await ReturnRequest.create({ order: order._id, user: requester.userId, items: selected, reason, comment, images, refundAmount: Math.min(refundAmount, order.pricing.total) });
  await transition(order, 'return_requested', { actor: requester.userId, actorType: 'customer', reason: `Return requested: ${reason}` });
  return rr;
}

async function listReturnsForUser(userId) {
  return ReturnRequest.find({ user: userId }).populate('order', 'orderNumber pricing.total status').sort({ createdAt: -1 }).lean();
}

async function listRefundsForUser(userId) {
  return Refund.find({ user: userId }).populate('order', 'orderNumber').select('-idempotencyKey').sort({ createdAt: -1 }).lean();
}

// ---------------- admin ----------------

async function adminList(q) {
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(100, Number(q.limit) || 25);
  const filter = {};
  if (q.status) filter.status = { $in: String(q.status).split(',') };
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.paymentMethod) filter.paymentMethod = q.paymentMethod;
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), 'i');
    const users = await User.find({ $or: [{ email: re }, { name: re }] }).select('_id').limit(50).lean();
    filter.$or = [{ orderNumber: re }, { guestEmail: re }, { 'shippingAddress.fullName': re }, { 'shippingAddress.phone': re }, { user: { $in: users.map((u) => u._id) } }];
  }
  const [items, total] = await Promise.all([
    Order.find(filter).populate('user', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select('-idempotencyKey -statusHistory').lean(),
    Order.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function adminGet(id) {
  const q = mongoose.isValidObjectId(id) ? { _id: id } : { orderNumber: id };
  const order = await Order.findOne(q).populate('user', 'name email phone').populate('statusHistory.actor', 'name email role').populate('payment').lean();
  if (!order) throw ApiError.notFound('Order not found');
  const [returns, refunds] = await Promise.all([ReturnRequest.find({ order: order._id }).lean(), Refund.find({ order: order._id }).populate('initiatedBy', 'name').lean()]);
  delete order.idempotencyKey;
  return { ...order, returns, refunds };
}

async function adminUpdateStatus(id, { status, reason }, actor) {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (order.paymentMethod === 'online' && order.paymentStatus !== 'paid' && ['confirmed', 'processing', 'packed', 'shipped'].includes(status)) {
    throw ApiError.badRequest('Online orders can only progress after payment is verified');
  }
  await transition(order, status, { actor, actorType: 'staff', reason });
  return order;
}

async function adminAddTracking(id, { carrier, trackingNumber, estimatedDelivery, markShipped }, actor) {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  order.tracking = {
    ...order.tracking?.toObject?.() ?? order.tracking,
    carrier, trackingNumber, url: shipping.trackingUrl(carrier, trackingNumber), updatedAt: new Date(),
    estimatedDelivery: estimatedDelivery ? new Date(estimatedDelivery) : order.tracking?.estimatedDelivery,
  };
  if (markShipped && ['packed', 'processing', 'confirmed'].includes(order.status)) {
    if (order.status !== 'packed') {
      // walk the lifecycle so history stays complete
      if (order.status === 'confirmed') pushStatus(order, 'processing', { actor, actorType: 'staff', reason: 'Auto-advanced on shipment' });
      if (order.status === 'processing') pushStatus(order, 'packed', { actor, actorType: 'staff', reason: 'Auto-advanced on shipment' });
    }
    await transition(order, 'shipped', { actor, actorType: 'staff', reason: `Shipped via ${carrier}` });
  } else {
    await order.save();
  }
  return order;
}

async function adminCancel(id, reason, actor) {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!['pending', 'confirmed', 'processing', 'packed', 'payment_failed'].includes(order.status)) throw ApiError.badRequest('This order can no longer be cancelled');
  const wasPaid = order.paymentStatus === 'paid';
  await transition(order, 'cancelled', { actor, actorType: 'staff', reason: reason || 'Cancelled by staff', force: true });
  if (wasPaid) {
    const paymentService = require('./paymentService');
    await paymentService.refundOrder(order, { amount: order.pricing.total, reason: reason || 'Order cancelled', actor });
  }
  return order;
}

async function adminListReturns({ status, page = 1, limit = 25 }) {
  const filter = status ? { status } : {};
  const [items, total] = await Promise.all([
    ReturnRequest.find(filter).populate('order', 'orderNumber pricing status paymentMethod').populate('user', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ReturnRequest.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

/** Approve (restock + refund) or reject a return request. */
async function adminDecideReturn(returnId, { decision, note, refund = true }, actor) {
  const rr = await ReturnRequest.findById(returnId);
  if (!rr) throw ApiError.notFound('Return request not found');
  if (rr.status !== 'requested') throw ApiError.badRequest('This return has already been decided');
  const order = await Order.findById(rr.order);
  rr.decidedBy = actor?._id; rr.decisionNote = note; rr.decidedAt = new Date();
  if (decision === 'reject') {
    rr.status = 'rejected';
    await rr.save();
    await transition(order, 'delivered', { actor, actorType: 'staff', reason: `Return rejected${note ? `: ${note}` : ''}` });
    bus.emitSafe(EVENTS.RETURN_DECIDED, { returnId: rr._id, orderId: order._id, decision: 'rejected' });
    return rr;
  }
  rr.status = 'approved';
  await rr.save();
  const lines = rr.items.map((i) => ({ product: order.items.find((x) => x.variantSku === i.variantSku).product, variantSku: i.variantSku, quantity: i.quantity }));
  await inventoryService.release(lines, 'return', order.orderNumber, actor?._id);
  await transition(order, 'returned', { actor, actorType: 'staff', reason: `Return approved${note ? `: ${note}` : ''}` });
  bus.emitSafe(EVENTS.RETURN_DECIDED, { returnId: rr._id, orderId: order._id, decision: 'approved' });
  if (refund) {
    const paymentService = require('./paymentService');
    await paymentService.refundOrder(order, { amount: rr.refundAmount, reason: `Return ${rr._id}`, actor, returnRequest: rr });
  }
  return rr;
}

const fmt = (p) => (p / 100).toFixed(2);

/** Printable invoice (HTML with escaped values). */
async function invoiceHtml(id, requester) {
  const order = requester?.isStaff ? await Order.findById(id) : await getOwned({ userId: requester?.userId }, id);
  if (!order) throw ApiError.notFound('Order not found');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const a = order.shippingAddress;
  const rows = order.items.map((i) => `<tr><td>${esc(i.name)}<br><small>${esc([i.size, i.color].filter(Boolean).join(' / '))} · ${esc(i.variantSku)}</small></td><td>${i.quantity}</td><td>₹${fmt(i.unitPrice)}</td><td>${(i.taxRateBp / 100).toFixed(0)}%</td><td>₹${fmt(i.lineTotal)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(order.orderNumber)}</title><style>body{font-family:Arial,sans-serif;color:#0f172a;max-width:800px;margin:24px auto;padding:0 16px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #e2e8f0;padding:8px;text-align:left;font-size:14px}.r{text-align:right}h1{font-size:22px}@media print{button{display:none}}</style></head><body>
<button onclick="window.print()">Print</button><h1>ShopSphere AI — Tax Invoice</h1>
<p><b>Order:</b> ${esc(order.orderNumber)}<br><b>Date:</b> ${order.createdAt.toISOString().slice(0, 10)}<br><b>Payment:</b> ${esc(order.paymentMethod.toUpperCase())} (${esc(order.paymentStatus)})</p>
<p><b>Ship to:</b><br>${esc(a.fullName)}<br>${esc(a.line1)} ${esc(a.line2 || '')}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.postalCode)}<br>${esc(a.phone)}</p>
<table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>GST</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table><tr><td>Subtotal</td><td class="r">₹${fmt(order.pricing.subtotal)}</td></tr><tr><td>Discount${order.coupon?.code ? ` (${esc(order.coupon.code)})` : ''}</td><td class="r">-₹${fmt(order.pricing.discount)}</td></tr><tr><td>Shipping</td><td class="r">₹${fmt(order.pricing.shipping)}</td></tr><tr><td>GST included</td><td class="r">₹${fmt(order.pricing.tax)}</td></tr><tr><th>Total</th><th class="r">₹${fmt(order.pricing.total)}</th></tr></table>
<p><small>Prices are inclusive of GST. This is a computer-generated invoice.</small></p></body></html>`;
}

async function exportCsv(q) {
  const { items } = await adminList({ ...q, page: 1, limit: 100 });
  const filter = {};
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
  if (q.status) filter.status = { $in: String(q.status).split(',') };
  const all = items.length < 100 ? items : await Order.find(filter).populate('user', 'name email').sort({ createdAt: -1 }).limit(10000).lean();
  return stringify(all.map((o) => ({
    orderNumber: o.orderNumber, date: new Date(o.createdAt).toISOString(), customer: o.user?.email || o.guestEmail, status: o.status,
    paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, items: o.items.reduce((s, i) => s + i.quantity, 0),
    subtotal: fmt(o.pricing.subtotal), discount: fmt(o.pricing.discount), shipping: fmt(o.pricing.shipping), total: fmt(o.pricing.total),
    city: o.shippingAddress?.city, state: o.shippingAddress?.state,
  })), { header: true });
}

/** Cancels unpaid online orders older than the payment window and releases their stock. */
async function expireUnpaidOrders(minutes = 30) {
  const cutoff = new Date(Date.now() - minutes * 60000);
  const stale = await Order.find({ paymentMethod: 'online', paymentStatus: { $in: ['pending', 'failed'] }, status: { $in: ['pending', 'payment_failed'] }, createdAt: { $lt: cutoff } }).limit(200);
  for (const o of stale) {
    // eslint-disable-next-line no-await-in-loop
    await transition(o, 'cancelled', { actorType: 'system', reason: 'Payment not completed in time', force: true });
  }
  return stale.length;
}

module.exports = {
  validateCheckout, createOrder, getOwned, listForUser, getForRequester, tracking, transition, cancelByCustomer, requestReturn,
  listReturnsForUser, listRefundsForUser, adminList, adminGet, adminUpdateStatus, adminAddTracking, adminCancel, adminListReturns,
  adminDecideReturn, invoiceHtml, exportCsv, expireUnpaidOrders, strip, pushStatus,
};
