'use strict';
const mongoose = require('mongoose');

/**
 * CMS content managed in the admin panel:
 * - kind 'page': static pages (about, privacy, terms, return-policy, shipping-policy, contact)
 * - kind 'home_section': ordered home page sections (type + config, e.g. product rail by tag)
 * - kind 'setting': site settings (announcement bar, footer links, contact info, store settings)
 */
const contentBlockSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['page', 'home_section', 'setting'], required: true, index: true },
    key: { type: String, required: true }, // slug or setting key
    title: String,
    body: String, // markdown/plain text for pages (rendered as text, never raw HTML)
    sectionType: {
      type: String,
      enum: ['hero', 'promo_banners', 'featured_categories', 'product_rail', 'seasonal', 'offers', 'brands', 'recently_viewed', 'testimonials', 'newsletter', 'recommended', null],
      default: null,
    },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    seo: { title: String, description: String },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
contentBlockSchema.index({ kind: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('ContentBlock', contentBlockSchema);
