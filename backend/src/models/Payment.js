'use strict';
const mongoose = require('mongoose');
const { PAYMENT_STATUS } = require('../constants');

/** Never stores card numbers/CVV — only provider references. */
const paymentSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    provider: { type: String, required: true },
    providerOrderId: { type: String, required: true, unique: true },
    providerPaymentId: { type: String, sparse: true, unique: true },
    amount: { type: Number, required: true }, // paise
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.CREATED },
    method: String,
    failureReason: String,
    refundedAmount: { type: Number, default: 0 },
    verifiedVia: { type: String, enum: ['signature', 'webhook', null], default: null },
    events: [{ type: { type: String }, at: { type: Date, default: Date.now }, data: mongoose.Schema.Types.Mixed, _id: false }],
  },
  { timestamps: true },
);

module.exports = mongoose.model('Payment', paymentSchema);
