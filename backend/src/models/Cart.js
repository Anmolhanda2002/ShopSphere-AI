'use strict';
const mongoose = require('mongoose');

const cartItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variantSku: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1, max: 10 },
  addedPrice: Number, // price when added (paise) – used only to display price changes, never for totals
  addedAt: { type: Date, default: Date.now },
});

const cartSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', sparse: true, unique: true },
    guestId: { type: String, sparse: true, unique: true },
    items: { type: [cartItemSchema], validate: [(v) => v.length <= 50, 'Cart cannot exceed 50 lines'] },
    couponCode: { type: String, uppercase: true },
    expiresAt: Date, // guest carts expire
  },
  { timestamps: true },
);
cartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Cart', cartSchema);
