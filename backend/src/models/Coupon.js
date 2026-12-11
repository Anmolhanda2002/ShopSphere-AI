'use strict';
const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: String,
    type: { type: String, enum: ['percentage', 'fixed'], required: true },
    value: { type: Number, required: true, min: 0 }, // percent (0-100) or paise
    maxDiscount: { type: Number, min: 0 }, // paise
    minOrderAmount: { type: Number, default: 0 }, // paise
    applicableCategories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    applicableProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    applicableBrands: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Brand' }],
    firstOrderOnly: { type: Boolean, default: false },
    startsAt: { type: Date, default: Date.now },
    expiresAt: Date,
    usageLimit: Number,
    usedCount: { type: Number, default: 0 },
    perUserLimit: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true },
    isPublic: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Coupon', couponSchema);
