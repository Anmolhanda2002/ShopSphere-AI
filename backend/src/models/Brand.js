'use strict';
const mongoose = require('mongoose');

const brandSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    logo: String,
    description: String,
    website: String,
    isActive: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false },
    seller: { name: String, rating: Number, location: String },
    productCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Brand', brandSchema);
