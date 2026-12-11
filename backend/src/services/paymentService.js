'use strict';
const env = require('../config/env');
const logger = require('../config/logger');
const Payment = require('../models/Payment');
const Order = require('../models/Order');
const Refund = require('../models/Refund');
const User = require('../models/User');
const WebhookEvent = require('../models/WebhookEvent');
const ApiError = require('../utils/ApiError');
const { getPaymentProvider } = require('../integrations/payments');
const { bus, EVENTS } = require('../events/eventBus');
const orderService = require('./orderService');

/**
 * Payment lifecycle. An order is only marked paid after the provider signature (client callback)
 * or a signed webhook is verified on the server — never because the frontend says so.
 */
async function createPaymentOrder(requester, orderId, guestToken) {
  const order = await orderService.getOwned(requester, orderId, guestToken);
  if (order.paymentMethod !== 'online') throw ApiError.badRequest('This order does not use online payment');
  if (order.paymentStatus === 'paid') throw ApiError.conflict('Order is already paid');
  if (!['pending', 'payment_failed'].includes(order.status)) throw ApiError.badRequest(`Cannot pay for an order that is ${order.status}`);
  const provider = getPaymentProvider();
  if (!provider.isConfigured()) throw ApiError.unavailable('Online payments are not configured');

  // Idempotent: reuse an open provider order for the same amount.
  let payment = await Payment.findOne({ order: order._id, status: 'created', amount: order.pricing.total, provider: provider.name });
  if (!payment) {
    const po = await provider.createOrder({ amount: order.pricing.total, currency: 'INR', receipt: order.orderNumber, notes: { orderNumber: order.orderNumber } });
    payment = await Payment.create({ order: order._id, user: order.user, provider: provider.name, providerOrderId: po.providerOrderId, amount: order.pricing.total, currency: 'INR', events: [{ type: 'created' }] });
    order.payment = payment._id;
    await order.save();
  }
  return {
    ...provider.publicConfig(),
    providerOrderId: payment.providerOrderId,
    amount: payment.amount,
    currency: payment.currency,
    orderId: order._id,
    orderNumber: order.orderNumber,
    prefill: { name: order.shippingAddress.fullName, contact: order.shippingAddress.phone, email: order.guestEmail },
  };
}

/** Marks a payment captured exactly once (safe for concurrent signature + webhook delivery). */
async function capture(payment, { providerPaymentId, method, via }) {
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['created', 'failed'] } },
    { status: 'captured', providerPaymentId, method, verifiedVia: via, $push: { events: { type: 'captured', data: { via } } } },
    { returnDocument: 'after' },
  );
  if (!updated) return Payment.findById(payment._id); // already captured — idempotent no-op
  const order = await Order.findById(payment.order);
  order.paymentStatus = 'paid';
  if (order.status === 'cancelled') {
    // Paid after the order expired: refund automatically rather than silently keep the money.
    await order.save();
    await refundOrder(order, { amount: updated.amount, reason: 'Payment received after order was cancelled', actor: null });
    return updated;
  }
  if (['pending', 'payment_failed'].includes(order.status)) {
    orderService.pushStatus(order, 'confirmed', { actorType: 'payment', reason: `Payment verified via ${via}` });
  }
  await order.save();
  if (order.user) await User.updateOne({ _id: order.user }, { $inc: { orderCount: 1, totalSpent: order.pricing.total } });
  bus.emitSafe(EVENTS.PAYMENT_CAPTURED, { orderId: order._id, paymentId: updated._id });
  bus.emitSafe(EVENTS.ORDER_STATUS_CHANGED, { orderId: order._id, status: 'confirmed' });
  return updated;
}

async function markFailed(payment, reason) {
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: 'created' },
    { status: 'failed', failureReason: String(reason || 'Payment failed').slice(0, 300), $push: { events: { type: 'failed', data: { reason } } } },
    { returnDocument: 'after' },
  );
  if (!updated) return payment;
  const order = await Order.findById(payment.order);
  if (order && order.paymentStatus !== 'paid' && order.status === 'pending') {
    order.paymentStatus = 'failed';
    orderService.pushStatus(order, 'payment_failed', { actorType: 'payment', reason: updated.failureReason });
    await order.save();
    bus.emitSafe(EVENTS.PAYMENT_FAILED, { orderId: order._id, reason: updated.failureReason });
  }
  return updated;
}

async function verify(requester, { providerOrderId, providerPaymentId, signature }, guestToken) {
  const payment = await Payment.findOne({ providerOrderId });
  if (!payment) throw ApiError.notFound('Payment not found');
  await orderService.getOwned(requester, payment.order, guestToken); // ownership
  const provider = getPaymentProvider(payment.provider);
  if (!provider.verifySignature({ providerOrderId, providerPaymentId, signature })) {
    await Payment.updateOne({ _id: payment._id }, { $push: { events: { type: 'signature_invalid' } } });
    throw ApiError.badRequest('Payment verification failed');
  }
  const captured = await capture(payment, { providerPaymentId, method: 'online', via: 'signature' });
  const order = await Order.findById(payment.order).lean();
  return { verified: true, paymentStatus: captured.status, orderStatus: order.status, orderNumber: order.orderNumber, orderId: order._id };
}

async function reportFailure(requester, { providerOrderId, reason }, guestToken) {
  const payment = await Payment.findOne({ providerOrderId });
  if (!payment) throw ApiError.notFound('Payment not found');
  await orderService.getOwned(requester, payment.order, guestToken);
  // Client-reported failure only moves a still-open payment to failed; it can never mark anything paid.
  await markFailed(payment, reason || 'Payment cancelled or failed at gateway');
  const order = await Order.findById(payment.order).select('status paymentStatus orderNumber').lean();
  return order;
}

/**
 * Signed webhook handler. Duplicate deliveries are detected by event id (unique index) and ignored.
 */
async function handleWebhook(providerName, rawBody, headers) {
  const provider = getPaymentProvider(providerName);
  const sig = headers['x-razorpay-signature'] || headers['x-webhook-signature'];
  if (!provider.verifyWebhook(rawBody, sig)) throw ApiError.unauthorized('Invalid webhook signature');
  const body = JSON.parse(rawBody.toString('utf8'));
  const evt = provider.parseWebhook(body, headers);
  if (!evt.eventId) throw ApiError.badRequest('Missing event id');
  try {
    await WebhookEvent.create({ provider: provider.name, eventId: evt.eventId, type: evt.type });
  } catch (e) {
    if (e.code === 11000) return { duplicate: true };
    throw e;
  }
  if (evt.type === 'payment.captured' || evt.type === 'payment.failed') {
    const payment = await Payment.findOne({ providerOrderId: evt.providerOrderId });
    if (!payment) { logger.warn({ eventId: evt.eventId }, 'Webhook for unknown payment'); return { ignored: true }; }
    if (evt.type === 'payment.captured') await capture(payment, { providerPaymentId: evt.providerPaymentId, method: evt.method, via: 'webhook' });
    else await markFailed(payment, evt.failureReason);
  } else if (evt.type === 'refund.processed' && evt.refundId) {
    const refund = await Refund.findOneAndUpdate({ providerRefundId: evt.refundId }, { status: 'processed' }, { returnDocument: 'after' });
    if (refund) await finalizeRefundIfComplete(refund.order);
  }
  return { processed: true, type: evt.type };
}

/** Sandbox-only: simulates the hosted payment page outcome for PAYMENT_PROVIDER=test. */
async function testGatewayAuthorize(requester, { providerOrderId, outcome }, guestToken) {
  if (env.isProd || env.PAYMENT_PROVIDER !== 'test') throw ApiError.notFound();
  const payment = await Payment.findOne({ providerOrderId, provider: 'test' });
  if (!payment) throw ApiError.notFound('Payment not found');
  await orderService.getOwned(requester, payment.order, guestToken);
  const provider = getPaymentProvider('test');
  const result = provider.authorize({ providerOrderId, outcome });
  if (!result.ok) await markFailed(payment, result.error);
  return result;
}

async function finalizeRefundIfComplete(orderId) {
  const order = await Order.findById(orderId);
  if (!order) return;
  const refunds = await Refund.find({ order: orderId, status: 'processed' }).lean();
  const refunded = refunds.reduce((s, r) => s + r.amount, 0);
  if (refunded >= order.pricing.total) {
    order.paymentStatus = 'refunded';
    if (order.status !== 'refunded' && order.status === 'refund_initiated') orderService.pushStatus(order, 'refunded', { actorType: 'payment', reason: 'Refund processed' });
  } else if (refunded > 0) {
    order.paymentStatus = 'partially_refunded';
    if (order.status === 'refund_initiated') orderService.pushStatus(order, 'refunded', { actorType: 'payment', reason: 'Partial refund processed' });
  }
  await order.save();
  if (order.status === 'refunded') bus.emitSafe(EVENTS.ORDER_STATUS_CHANGED, { orderId: order._id, status: 'refunded' });
}

/**
 * Refund through the payment integration (idempotent per order + return request).
 * COD orders are refunded manually (bank transfer) and recorded as such.
 */
async function refundOrder(orderDoc, { amount, reason, actor, returnRequest }) {
  const order = orderDoc._id ? await Order.findById(orderDoc._id) : orderDoc;
  const idempotencyKey = `${order._id}:${returnRequest?._id || 'order'}`;
  const existing = await Refund.findOne({ idempotencyKey });
  if (existing) return existing;
  const alreadyRefunded = (await Refund.find({ order: order._id, status: { $ne: 'failed' } }).lean()).reduce((s, r) => s + r.amount, 0);
  const refundable = order.pricing.total - alreadyRefunded;
  const amt = Math.min(amount ?? refundable, refundable);
  if (amt <= 0) throw ApiError.badRequest('Nothing left to refund on this order');
  const isCod = order.paymentMethod === 'cod';
  if (!isCod && order.paymentStatus !== 'paid' && order.paymentStatus !== 'partially_refunded') throw ApiError.badRequest('Order has no captured payment to refund');
  if (isCod && order.paymentStatus !== 'paid') {
    // COD not yet collected (cancelled before delivery) — nothing to refund.
    return null;
  }
  const refund = await Refund.create({ order: order._id, user: order.user, returnRequest: returnRequest?._id, amount: amt, reason, initiatedBy: actor?._id, idempotencyKey, method: isCod ? 'manual_cod' : 'original_payment', status: 'initiated' });

  if (!['refund_initiated', 'refunded'].includes(order.status)) {
    if (['returned', 'cancelled'].includes(order.status)) orderService.pushStatus(order, 'refund_initiated', { actor, actorType: actor ? 'staff' : 'system', reason });
  }
  await order.save();
  bus.emitSafe(EVENTS.REFUND_INITIATED, { orderId: order._id, amount: amt });

  try {
    if (isCod) {
      refund.status = 'processed';
      refund.provider = 'manual';
    } else {
      const payment = await Payment.findById(order.payment);
      const provider = getPaymentProvider(payment.provider);
      const r = await provider.refund({ providerPaymentId: payment.providerPaymentId, amount: amt, notes: { orderNumber: order.orderNumber } });
      refund.provider = payment.provider;
      refund.providerRefundId = r.providerRefundId;
      refund.status = r.status;
      payment.refundedAmount += amt;
      payment.status = payment.refundedAmount >= payment.amount ? 'refunded' : 'partially_refunded';
      payment.events.push({ type: 'refund', data: { amount: amt, refundId: r.providerRefundId } });
      await payment.save();
    }
    await refund.save();
    if (refund.status === 'processed') await finalizeRefundIfComplete(order._id);
  } catch (err) {
    refund.status = 'failed';
    refund.error = err.message.slice(0, 300);
    await refund.save();
    logger.error({ orderId: String(order._id), err: err.message }, 'Refund failed');
    throw ApiError.unavailable(`Refund could not be processed: ${err.message}`);
  }
  if (order.user) await User.updateOne({ _id: order.user }, { $inc: { totalSpent: -amt } });
  return refund;
}

module.exports = { createPaymentOrder, verify, reportFailure, handleWebhook, testGatewayAuthorize, refundOrder, capture, markFailed };
