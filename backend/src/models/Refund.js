'use strict';
const mongoose = require('mongoose');

const refundSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
    returnRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ReturnRequest' },
    amount: { type: Number, required: true }, // paise
    provider: String,
    providerRefundId: { type: String, sparse: true, unique: true },
    method: { type: String, enum: ['original_payment', 'manual_cod'], default: 'original_payment' },
    status: { type: String, enum: ['initiated', 'processed', 'failed'], default: 'initiated' },
    reason: String,
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    idempotencyKey: { type: String, unique: true, sparse: true },
    error: String,
  },
  { timestamps: true },
);

module.exports = mongoose.model('Refund', refundSchema);
