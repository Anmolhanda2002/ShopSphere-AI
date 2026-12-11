'use strict';
const env = require('../../config/env');
const { hmacSha256, safeEqual } = require('../../utils/crypto');

/**
 * Razorpay adapter (REST API). Checkout flow:
 *  1. createOrder -> Razorpay order id returned to the client with the public key id
 *  2. client opens Razorpay Checkout; on success it posts razorpay_payment_id + signature to /payments/verify
 *  3. verifySignature: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
 *  4. webhooks (payment.captured / payment.failed / refund.processed) verified with the webhook secret
 */
const API = 'https://api.razorpay.com/v1';

function authHeader() {
  return `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;
}

async function call(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.description || `Razorpay error ${res.status}`);
  return json;
}

module.exports = {
  name: 'razorpay',
  isConfigured: () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
  publicConfig: () => ({ provider: 'razorpay', keyId: env.RAZORPAY_KEY_ID }),

  async createOrder({ amount, currency, receipt, notes }) {
    const o = await call('/orders', { amount, currency, receipt, notes, payment_capture: 1 });
    return { providerOrderId: o.id, amount: o.amount, currency: o.currency };
  },

  verifySignature({ providerOrderId, providerPaymentId, signature }) {
    const expected = hmacSha256(env.RAZORPAY_KEY_SECRET, `${providerOrderId}|${providerPaymentId}`);
    return safeEqual(expected, signature);
  },

  verifyWebhook(rawBody, signatureHeader) {
    if (!env.RAZORPAY_WEBHOOK_SECRET || !signatureHeader) return false;
    return safeEqual(hmacSha256(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signatureHeader);
  },

  /** Normalises a Razorpay webhook payload into { eventId, type, providerOrderId, providerPaymentId, ... }. */
  parseWebhook(body, headers) {
    const entity = body?.payload?.payment?.entity || {};
    const refund = body?.payload?.refund?.entity;
    const map = { 'payment.captured': 'payment.captured', 'payment.failed': 'payment.failed', 'order.paid': 'payment.captured', 'refund.processed': 'refund.processed' };
    return {
      eventId: headers['x-razorpay-event-id'] || `${body.event}:${entity.id || refund?.id}`,
      type: map[body.event] || body.event,
      providerOrderId: entity.order_id,
      providerPaymentId: entity.id,
      method: entity.method,
      failureReason: entity.error_description,
      refundId: refund?.id,
    };
  },

  async refund({ providerPaymentId, amount, notes }) {
    const r = await call(`/payments/${providerPaymentId}/refund`, { amount, notes });
    return { providerRefundId: r.id, status: r.status === 'processed' ? 'processed' : 'initiated' };
  },
};
