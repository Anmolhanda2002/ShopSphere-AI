'use strict';
const mongoose = require('mongoose');

const voiceCommandLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sessionId: String,
    platform: { type: String, enum: ['web', 'mobile'], default: 'web' },
    transcript: { type: String, maxlength: 500 },
    normalized: String,
    intent: String,
    engine: String,
    action: mongoose.Schema.Types.Mixed,
    valid: Boolean,
    executed: Boolean,
    resultCount: Number,
    error: String,
    latencyMs: Number,
  },
  { timestamps: true },
);
voiceCommandLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('VoiceCommandLog', voiceCommandLogSchema);
