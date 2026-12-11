'use strict';
const mongoose = require('mongoose');

/** Records processed provider webhook event ids so duplicate deliveries are ignored (idempotency). */
const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    eventId: { type: String, required: true },
    type: String,
    processedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
