'use strict';
const crypto = require('crypto');
const env = require('../../config/env');
const { hmacSha256, safeEqual } = require('../../utils/crypto');

/**
 * Sandbox payment gateway for development and automated tests (PAYMENT_PROVIDER=test).
 * It mirrors Razorpay's contract exactly (order id, payment id, HMAC signature, signed webhooks)
 * so the same verification code paths run. The "hosted checkout" is the /payments/test-gateway/*
 * endpoint, which is disabled in production (env validation refuses PAYMENT_PROVIDER=test there).
 * Test card behaviour: outcome 'success' captures, 'failure' declines.
 */
module.exports = {
  name: 'test',
  isConfigured: () => true,
  publicConfig: () => ({ provider: 'test', keyId: 'test_key', checkoutUrl: '/api/v1/payments/test-gateway/authorize' }),

  async createOrder({ amount, currency }) {
    const id = `order_test_${crypto.randomBytes(8).toString('hex')}`;
    return { providerOrderId: id, amount, currency };
  },

  /** Simulates the customer completing (or failing) payment on the hosted gateway page. Caller checks the order exists. */
  authorize({ providerOrderId, outcome }) {
    const providerPaymentId = `pay_test_${crypto.randomBytes(8).toString('hex')}`;
    if (outcome !== 'success') return { ok: false, providerPaymentId, error: 'Card declined by issuer (test)' };
    const signature = hmacSha256(env.TEST_GATEWAY_SECRET, `${providerOrderId}|${providerPaymentId}`);
    return { ok: true, providerOrderId, providerPaymentId, signature };
  },

  verifySignature({ providerOrderId, providerPaymentId, signature }) {
    const expected = hmacSha256(env.TEST_GATEWAY_SECRET, `${providerOrderId}|${providerPaymentId}`);
    return typeof signature === 'string' && safeEqual(expected, signature);
  },

  signWebhook: (rawBody) => hmacSha256(env.TEST_GATEWAY_SECRET, rawBody),

  verifyWebhook(rawBody, signatureHeader) {
    if (!signatureHeader) return false;
    return safeEqual(hmacSha256(env.TEST_GATEWAY_SECRET, rawBody), signatureHeader);
  },

  parseWebhook(body) {
    return {
      eventId: body.id,
      type: body.event,
      providerOrderId: body.payload?.orderId,
      providerPaymentId: body.payload?.paymentId,
      method: 'test_card',
      failureReason: body.payload?.reason,
    };
  },

  async refund({ amount }) {
    return { providerRefundId: `rfnd_test_${crypto.randomBytes(8).toString('hex')}`, status: 'processed', amount };
  },
};
