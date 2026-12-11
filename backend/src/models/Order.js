'use strict';
const mongoose = require('mongoose');
const orderItemSchema = require('./OrderItem');
const { addressSnapshotSchema } = require('./Address');
const { ORDER_STATUS } = require('../constants');

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: Object.values(ORDER_STATUS), required: true },
    at: { type: Date, default: Date.now },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorType: { type: String, enum: ['customer', 'staff', 'system', 'payment'], default: 'system' },
    reason: String,
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    guestEmail: { type: String, lowercase: true },
    guestToken: { type: String, select: false }, // hashed token allowing guests to view their order
    idempotencyKey: { type: String },
    items: { type: [orderItemSchema], validate: [(v) => v.length > 0, 'Order must have items'] },
    shippingAddress: { type: addressSnapshotSchema, required: true },
    shippingMethod: { id: String, label: String, minDays: Number, maxDays: Number },
    pricing: {
      subtotal: { type: Number, required: true },
      discount: { type: Number, default: 0 },
      shipping: { type: Number, default: 0 },
      codFee: { type: Number, default: 0 },
      tax: { type: Number, default: 0 }, // included in subtotal (tax-inclusive pricing)
      total: { type: Number, required: true },
      currency: { type: String, default: 'INR' },
    },
    coupon: { code: String, discount: Number },
    paymentMethod: { type: String, enum: ['online', 'cod'], required: true },
    paymentStatus: { type: String, enum: ['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cod_pending'], default: 'pending' },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
    status: { type: String, enum: Object.values(ORDER_STATUS), default: ORDER_STATUS.PENDING, index: true },
    statusHistory: [statusHistorySchema],
    tracking: { carrier: String, trackingNumber: String, url: String, estimatedDelivery: Date, updatedAt: Date },
    stockReserved: { type: Boolean, default: false },
    cancelReason: String,
    deliveredAt: Date,
    notes: String,
  },
  { timestamps: true },
);
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ 'items.product': 1 });
orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
orderSchema.index({ 'coupon.code': 1, user: 1 });

module.exports = mongoose.model('Order', orderSchema);
