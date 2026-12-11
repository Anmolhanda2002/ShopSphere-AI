'use strict';
const mongoose = require('mongoose');

/**
 * Per-variant inventory metadata (warehouse, supplier, thresholds). The stock quantity itself is
 * authoritative on Product.variants[].stock so it can be reserved atomically during checkout.
 */
const inventorySchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    variantSku: { type: String, required: true, uppercase: true },
    warehouse: { type: String, default: 'MAIN-BLR' },
    binLocation: String,
    lowStockThreshold: { type: Number, default: 5 },
    reorderQuantity: { type: Number, default: 50 },
    supplier: { name: String, contact: String, email: String, leadTimeDays: Number },
    lastRestockedAt: Date,
    lowStockAlertedAt: Date,
  },
  { timestamps: true },
);
inventorySchema.index({ variantSku: 1, warehouse: 1 }, { unique: true });

module.exports = mongoose.model('Inventory', inventorySchema);
