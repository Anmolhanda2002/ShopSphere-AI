'use strict';
const mongoose = require('mongoose');
const productVariantSchema = require('./ProductVariant');
const { discountPercent } = require('../utils/money');

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, lowercase: true },
    sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
    shortDescription: { type: String, maxlength: 500 },
    description: { type: String, maxlength: 10000 },
    rootCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', index: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    subcategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
    categoryPath: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', required: true },
    brandName: { type: String, trim: true },
    gender: { type: String, enum: ['men', 'women', 'kids', 'unisex', null], default: null },
    images: [{ url: { type: String, required: true }, alt: String, isFallback: Boolean, _id: false }],
    videos: [{ url: String, title: String, _id: false }],
    /** Category-specific attributes; `attrs` mirrors them as k/v pairs for indexed faceting. */
    attributes: { type: Map, of: String, default: {} },
    attrs: [{ k: String, v: String, _id: false }],
    variants: { type: [productVariantSchema], validate: [(v) => v.length > 0, 'At least one variant is required'] },
    // Denormalised fields recomputed from variants (pre-validate hook & inventory service).
    price: { type: Number, min: 0 },
    maxPrice: { type: Number, min: 0 },
    compareAtPrice: { type: Number, min: 0 },
    discountPercent: { type: Number, default: 0 },
    totalStock: { type: Number, default: 0 },
    inStock: { type: Boolean, default: true },
    colors: [String],
    sizes: [String],
    material: String,
    tags: [String],
    searchKeywords: [String],
    seo: { title: String, description: String },
    status: { type: String, enum: ['draft', 'active', 'inactive', 'scheduled'], default: 'active' },
    publishAt: Date,
    isFeatured: { type: Boolean, default: false },
    isBestseller: { type: Boolean, default: false },
    isNewArrival: { type: Boolean, default: false },
    rating: {
      average: { type: Number, default: 0 },
      count: { type: Number, default: 0 },
      distribution: {
        1: { type: Number, default: 0 }, 2: { type: Number, default: 0 }, 3: { type: Number, default: 0 },
        4: { type: Number, default: 0 }, 5: { type: Number, default: 0 },
      },
    },
    salesCount: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    warranty: String,
    returnPolicyDays: { type: Number, default: 7 },
    sizeGuide: String,
    deletedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Indexes reviewed against productSearchService query shapes.
productSchema.index({ status: 1, deletedAt: 1, categoryPath: 1, price: 1 });
productSchema.index({ status: 1, deletedAt: 1, categoryPath: 1, salesCount: -1 });
productSchema.index({ status: 1, deletedAt: 1, brand: 1, price: 1 });
productSchema.index({ status: 1, deletedAt: 1, createdAt: -1 });
productSchema.index({ status: 1, deletedAt: 1, 'rating.average': -1 });
productSchema.index({ colors: 1 });
productSchema.index({ sizes: 1 });
productSchema.index({ 'attrs.k': 1, 'attrs.v': 1 });
productSchema.index({ 'variants.sku': 1 });
productSchema.index({ totalStock: 1 });
productSchema.index({ isFeatured: 1, status: 1 });
productSchema.index({ isBestseller: 1, status: 1 });
productSchema.index(
  { name: 'text', brandName: 'text', tags: 'text', searchKeywords: 'text', shortDescription: 'text' },
  { weights: { name: 10, brandName: 6, searchKeywords: 5, tags: 4, shortDescription: 1 }, name: 'product_text' },
);

/** Recompute denormalised price/stock/facet fields from variants & attributes. */
productSchema.methods.recomputeDerived = function recomputeDerived() {
  const active = this.variants.filter((v) => v.isActive !== false);
  const list = active.length ? active : this.variants;
  const prices = list.map((v) => v.price);
  this.price = Math.min(...prices);
  this.maxPrice = Math.max(...prices);
  const cheapest = list.find((v) => v.price === this.price);
  this.compareAtPrice = cheapest.compareAtPrice || cheapest.price;
  this.discountPercent = discountPercent(this.price, this.compareAtPrice);
  this.totalStock = list.reduce((s, v) => s + (v.stock || 0), 0);
  this.inStock = this.totalStock > 0;
  this.colors = [...new Set(list.map((v) => v.color).filter(Boolean))];
  this.sizes = [...new Set(list.map((v) => v.size).filter(Boolean))];
  const attrs = this.attributes instanceof Map ? Object.fromEntries(this.attributes) : (this.attributes || {});
  // Product-level attributes plus distinct variant-level attributes (e.g. each RAM/storage tier) are facetable.
  const pairs = new Map();
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== '') pairs.set(`${k}\u0000${v}`, { k, v: String(v) });
  for (const variant of list) {
    const va = variant.attributes instanceof Map ? Object.fromEntries(variant.attributes) : (variant.attributes || {});
    for (const [k, v] of Object.entries(va)) if (v != null && v !== '') pairs.set(`${k}\u0000${v}`, { k, v: String(v) });
  }
  this.attrs = [...pairs.values()];
  if (attrs.material) this.material = attrs.material;
};

productSchema.pre('validate', function preValidate() {
  if (this.variants && this.variants.length) this.recomputeDerived();
});

module.exports = mongoose.model('Product', productSchema);
