'use strict';
const env = require('../../config/env');
const razorpay = require('./razorpayProvider');
const testGateway = require('./testGatewayProvider');

/** Provider-independent payment adapter registry. Add new providers by implementing the same interface. */
const providers = { razorpay, test: testGateway };

function getPaymentProvider(name = env.PAYMENT_PROVIDER) {
  const p = providers[name];
  if (!p) throw new Error(`Unknown payment provider ${name}`);
  return p;
}

module.exports = { getPaymentProvider, providers };
