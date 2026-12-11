'use strict';
const mongoose = require('mongoose');

/**
 * Hierarchical categories (materialised ancestors). `filters` declares which facet filters apply,
 * so clothing exposes size/gender/material while electronics exposes ram/storage/screen size.
 */
const filterDefSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // size | color | gender | material | brand | price | attr.<name>
    label: { type: String, required: true },
    type: { type: String, enum: ['multi', 'range', 'boolean'], default: 'multi' },
  },
  { _id: false },
);

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: String,
    image: String,
    parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    ancestors: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    level: { type: Number, default: 0 },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false },
    taxRateBp: { type: Number, default: 1800 }, // GST in basis points; prices are tax-inclusive
    filters: [filterDefSchema],
    synonyms: [String],
    gender: { type: String, enum: ['men', 'women', 'kids', null], default: null },
    seo: { title: String, description: String },
    productCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
categorySchema.index({ ancestors: 1 });
categorySchema.index({ parent: 1, sortOrder: 1 });

module.exports = mongoose.model('Category', categorySchema);
