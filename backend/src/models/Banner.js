'use strict';
const mongoose = require('mongoose');

const bannerSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    subtitle: String,
    image: { type: String, required: true },
    mobileImage: String,
    ctaLabel: String,
    ctaLink: { type: String, match: /^\/[A-Za-z0-9\-_/?=&%.]*$/ }, // internal links only
    placement: { type: String, enum: ['hero', 'promo', 'seasonal', 'offer'], default: 'hero', index: true },
    theme: { type: String, enum: ['light', 'dark'], default: 'dark' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    startsAt: Date,
    endsAt: Date,
  },
  { timestamps: true },
);

module.exports = mongoose.model('Banner', bannerSchema);
