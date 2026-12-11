'use strict';
const mongoose = require('mongoose');

/**
 * Variant schema. Variants are embedded in Product (bounded: sizes x colours, typically < 40),
 * which lets the listing query filter on price/size/colour/stock with a single indexed read and
 * lets stock be decremented atomically with a positional update. Stock lives here (authoritative);
 * the Inventory collection holds per-variant warehouse/supplier/threshold metadata.
 */
const productVariantSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    size: { type: String, trim: true },
    color: { type: String, trim: true },
    colorHex: String,
    attributes: { type: Map, of: String },
    price: { type: Number, required: true, min: 0 }, // paise
    compareAtPrice: { type: Number, min: 0 }, // paise (MRP)
    stock: { type: Number, required: true, min: 0, default: 0 },
    image: String,
    isActive: { type: Boolean, default: true },
  },
  { _id: true },
);

module.exports = productVariantSchema;
