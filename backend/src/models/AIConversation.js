'use strict';
const mongoose = require('mongoose');

const aiConversationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    guestId: { type: String, index: true },
    title: { type: String, default: 'New conversation' },
    channel: { type: String, enum: ['web', 'mobile', 'voice'], default: 'web' },
    /** Structured shopping context for multi-turn follow-ups (last shown products, active filters). */
    context: {
      lastProductIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
      focusedProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
      filters: { type: mongoose.Schema.Types.Mixed, default: {} },
      pendingConfirmation: mongoose.Schema.Types.Mixed,
    },
    messageCount: { type: Number, default: 0 },
    escalated: { type: Boolean, default: false },
    lastMessageAt: { type: Date, default: Date.now },
    deletedAt: Date,
  },
  { timestamps: true },
);
aiConversationSchema.index({ user: 1, lastMessageAt: -1 });

module.exports = mongoose.model('AIConversation', aiConversationSchema);
