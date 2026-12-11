'use strict';
const mongoose = require('mongoose');

/** AI observability record. Contains no passwords, tokens, payment data or raw PII. */
const aiUsageLogSchema = new mongoose.Schema(
  {
    requestId: { type: String, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'AIConversation' },
    kind: { type: String, enum: ['chat', 'embedding', 'voice_interpret', 'transcribe'], default: 'chat' },
    provider: String,
    model: String,
    engine: String,
    intent: String,
    inputTokens: Number,
    outputTokens: Number,
    estimatedCostUsd: Number,
    latencyMs: Number,
    retrievalMs: Number,
    retrievedDocumentIds: [String],
    toolsUsed: [String],
    success: { type: Boolean, default: true },
    error: String,
  },
  { timestamps: true },
);
aiUsageLogSchema.index({ createdAt: -1 });
aiUsageLogSchema.index({ success: 1, createdAt: -1 });

module.exports = mongoose.model('AIUsageLog', aiUsageLogSchema);
