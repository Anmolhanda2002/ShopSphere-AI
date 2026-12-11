'use strict';
const mongoose = require('mongoose');

/** Customer <-> support conversation. Messages live in ChatMessage (never embedded/unbounded). */
const conversationSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject: { type: String, default: 'Support request' },
    status: { type: String, enum: ['open', 'pending', 'closed'], default: 'open', index: true },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    source: { type: String, enum: ['web', 'mobile', 'ai_handoff'], default: 'web' },
    aiConversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AIConversation' },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    lastMessageAt: { type: Date, default: Date.now },
    lastMessagePreview: String,
    unreadByCustomer: { type: Number, default: 0 },
    unreadByStaff: { type: Number, default: 0 },
    closedAt: Date,
  },
  { timestamps: true },
);
conversationSchema.index({ status: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
