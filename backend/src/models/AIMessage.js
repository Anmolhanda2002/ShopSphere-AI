'use strict';
const mongoose = require('mongoose');

const aiMessageSchema = new mongoose.Schema(
  {
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AIConversation', required: true },
    role: { type: String, enum: ['user', 'assistant', 'tool', 'system'], required: true },
    content: { type: String, default: '' },
    /** Structured UI payloads: product cards, comparison table, actions, quick replies, sources. */
    products: [{ type: mongoose.Schema.Types.Mixed }],
    comparison: mongoose.Schema.Types.Mixed,
    actions: [{ type: mongoose.Schema.Types.Mixed }],
    quickReplies: [String],
    sources: [{ documentId: String, title: String, score: Number, _id: false }],
    toolCalls: [{ name: String, args: mongoose.Schema.Types.Mixed, success: Boolean, _id: false }],
    intent: String,
    engine: { type: String, enum: ['llm', 'rule-based', 'fallback'], default: 'rule-based' },
    feedback: { rating: { type: String, enum: ['up', 'down', null], default: null }, comment: String },
    unanswered: { type: Boolean, default: false },
  },
  { timestamps: true },
);
aiMessageSchema.index({ conversation: 1, createdAt: 1 });
aiMessageSchema.index({ unanswered: 1, createdAt: -1 });

module.exports = mongoose.model('AIMessage', aiMessageSchema);
