'use strict';
const mongoose = require('mongoose');

const inventoryMovementSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    variantSku: { type: String, required: true, index: true },
    type: { type: String, enum: ['restock', 'adjustment', 'sale', 'cancellation', 'return', 'purchase', 'initial'], required: true },
    quantity: { type: Number, required: true }, // signed delta
    stockAfter: Number,
    reason: String,
    reference: String, // order number, purchase order id, etc.
    unitCost: Number, // paise, for purchase records
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
inventoryMovementSchema.index({ createdAt: -1 });

module.exports = mongoose.model('InventoryMovement', inventoryMovementSchema);
