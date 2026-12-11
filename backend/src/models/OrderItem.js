'use strict';
const mongoose = require('mongoose');

/**
 * Order line snapshot. Embedded in Order (an order's line count is small and bounded, and lines are
 * always read with their order). Prices are server-computed snapshots in paise.
 */
const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  slug: String,
  image: String,
  brandName: String,
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
  variantSku: { type: String, required: true },
  size: String,
  color: String,
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true },
  compareAtPrice: Number,
  lineTotal: { type: Number, required: true },
  discountShare: { type: Number, default: 0 },
  taxRateBp: { type: Number, default: 1800 },
  taxAmount: { type: Number, default: 0 },
  returnPolicyDays: { type: Number, default: 7 },
});

module.exports = orderItemSchema;
