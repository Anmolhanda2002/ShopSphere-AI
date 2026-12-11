'use strict';
const mongoose = require('mongoose');

const searchLogSchema = new mongoose.Schema(
  {
    query: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resultCount: Number,
    source: { type: String, enum: ['search', 'voice', 'ai'], default: 'search' },
  },
  { timestamps: true },
);
searchLogSchema.index({ createdAt: -1 });
searchLogSchema.index({ query: 1 });
searchLogSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('SearchLog', searchLogSchema);
