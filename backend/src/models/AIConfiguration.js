'use strict';
const mongoose = require('mongoose');

/** Singleton (key: 'default'). API keys are AES-GCM encrypted and never returned to clients. */
const aiConfigurationSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    enabled: { type: Boolean, default: true },
    voiceEnabled: { type: Boolean, default: true },
    provider: { type: String, enum: ['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama'], default: 'none' },
    model: String,
    baseUrl: String,
    apiKeyEncrypted: { type: String, select: false },
    fallbackProvider: { type: String, enum: ['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama'], default: 'none' },
    fallbackModel: String,
    fallbackBaseUrl: String,
    fallbackApiKeyEncrypted: { type: String, select: false },
    temperature: { type: Number, default: 0.3, min: 0, max: 2 },
    maxOutputTokens: { type: Number, default: 800, min: 64, max: 8192 },
    systemPrompt: String,
    personality: { type: String, default: 'friendly, concise and helpful' },
    fallbackResponse: { type: String, default: "I'm having trouble answering right now. You can browse products, or I can connect you with our support team." },
    rag: {
      enabled: { type: Boolean, default: true },
      topK: { type: Number, default: 5 },
      minScore: { type: Number }, // unset = auto threshold per embedding model (see retrievalService)
      collections: { type: [String], default: ['policy', 'faq', 'size_guide', 'warranty', 'article', 'upload_pdf', 'upload_text', 'category', 'brand', 'support_doc'] },
    },
    rateLimit: { windowSeconds: { type: Number, default: 60 }, maxRequests: { type: Number, default: 20 } },
    costPer1kInputTokens: { type: Number, default: 0 }, // USD micro-cents, admin-configured for estimates
    costPer1kOutputTokens: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('AIConfiguration', aiConfigurationSchema);
