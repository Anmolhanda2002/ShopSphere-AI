'use strict';
const mongoose = require('mongoose');

/** Minimal first-party product analytics. No PII beyond the user id; sessionId is a random client id. */
const analyticsEventSchema = new mongoose.Schema(
  {
    event: {
      type: String,
      enum: ['product_viewed', 'search_performed', 'filter_applied', 'voice_command_executed', 'add_to_cart', 'checkout_started', 'purchase_completed', 'wishlist_updated', 'ai_conversation_started'],
      required: true,
    },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sessionId: String,
    platform: { type: String, enum: ['web', 'mobile', 'server'], default: 'web' },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    properties: mongoose.Schema.Types.Mixed,
  },
  { timestamps: true },
);
analyticsEventSchema.index({ event: 1, createdAt: -1 });
analyticsEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });

module.exports = mongoose.model('AnalyticsEvent', analyticsEventSchema);
