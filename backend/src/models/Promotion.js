'use strict';
const mongoose = require('mongoose');

/**
 * Scheduled promotion campaign: applies a percentage price reduction to matching products for a
 * window. Activation/deactivation is performed by the scheduled promotion job; original prices are
 * restored from `snapshot` when the campaign ends.
 */
const promotionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: String,
    discountPercent: { type: Number, min: 1, max: 90, required: true },
    categories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    brands: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Brand' }],
    products: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: ['scheduled', 'active', 'ended', 'cancelled'], default: 'scheduled', index: true },
    bannerText: String,
    affectedProducts: { type: Number, default: 0 },
    snapshot: { type: [{ product: mongoose.Schema.Types.ObjectId, sku: String, price: Number, _id: false }], select: false },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Promotion', promotionSchema);
