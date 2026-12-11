'use strict';
const mongoose = require('mongoose');

const returnRequestSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: [{ variantSku: String, quantity: Number, _id: false }],
    reason: { type: String, enum: ['damaged', 'wrong_item', 'size_issue', 'quality', 'not_as_described', 'changed_mind', 'other'], required: true },
    comment: { type: String, maxlength: 1000 },
    images: [String],
    status: { type: String, enum: ['requested', 'approved', 'rejected', 'received', 'refunded'], default: 'requested', index: true },
    refundAmount: Number, // paise
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decisionNote: String,
    decidedAt: Date,
  },
  { timestamps: true },
);

module.exports = mongoose.model('ReturnRequest', returnRequestSchema);
