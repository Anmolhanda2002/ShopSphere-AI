'use strict';
const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: String,
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, maxlength: 120 },
    body: { type: String, maxlength: 3000 },
    images: [String],
    isVerifiedPurchase: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    moderationNote: String,
    helpfulCount: { type: Number, default: 0 },
    helpfulVoters: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], select: false },
    reports: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, reason: String, at: { type: Date, default: Date.now }, _id: false }],
    reportCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
reviewSchema.index({ product: 1, status: 1, createdAt: -1 });
reviewSchema.index({ product: 1, user: 1 }, { unique: true });

module.exports = mongoose.model('Review', reviewSchema);
