'use strict';
const mongoose = require('mongoose');
const AIConfiguration = require('../models/AIConfiguration');
const AIUsageLog = require('../models/AIUsageLog');
const AIMessage = require('../models/AIMessage');
const VoiceCommandLog = require('../models/VoiceCommandLog');
const { encrypt } = require('../utils/crypto');
const { buildPagination } = require('../utils/pagination');
const { build } = require('../ai/providers');
const { loadConfig } = require('../ai/providers');

/** Returns the AI configuration WITHOUT secrets — only whether a key is set. */
async function getConfig() {
  let cfg = await AIConfiguration.findOne({ key: 'default' }).select('+apiKeyEncrypted +fallbackApiKeyEncrypted').lean();
  if (!cfg) cfg = (await AIConfiguration.create({ key: 'default' })).toObject();
  const { apiKeyEncrypted, fallbackApiKeyEncrypted, ...safe } = cfg;
  const effective = await loadConfig();
  return { ...safe, hasApiKey: Boolean(apiKeyEncrypted), hasFallbackApiKey: Boolean(fallbackApiKeyEncrypted), effectiveProvider: effective.provider, providerSource: cfg.provider && cfg.provider !== 'none' ? 'admin' : (effective.provider !== 'none' ? 'environment' : 'none') };
}

async function updateConfig(data, actor) {
  const { apiKey, clearApiKey, fallbackApiKey, rag, rateLimit, ...rest } = data;
  const set = { ...rest, updatedBy: actor?._id };
  if (apiKey) set.apiKeyEncrypted = encrypt(apiKey);
  if (clearApiKey) set.apiKeyEncrypted = null;
  if (fallbackApiKey) set.fallbackApiKeyEncrypted = encrypt(fallbackApiKey);
  for (const [k, v] of Object.entries(rag || {})) set[`rag.${k}`] = v;
  for (const [k, v] of Object.entries(rateLimit || {})) set[`rateLimit.${k}`] = v;
  await AIConfiguration.updateOne({ key: 'default' }, { $set: set }, { upsert: true });
  return getConfig();
}

/** Tests the configured provider with a tiny request; never echoes the key. */
async function testConnection() {
  const cfg = await loadConfig();
  const provider = build({ provider: cfg.provider, model: cfg.model, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl });
  if (!provider) return { ok: false, error: 'No provider configured (or API key missing). The assistant runs on the rule-based engine.' };
  const health = await provider.healthCheck();
  if (!health.ok) return health;
  try {
    const t = Date.now();
    const r = await provider.generateResponse({ messages: [{ role: 'user', content: 'Reply with the single word: pong' }], maxTokens: 10, temperature: 0 });
    return { ok: true, latencyMs: Date.now() - t, sample: r.content.slice(0, 40), models: (await provider.getModels().catch(() => [])).slice(0, 50) };
  } catch (e) { return { ok: false, error: e.message.slice(0, 300) }; }
}

async function usage({ from, to }) {
  const match = { createdAt: { $gte: from, $lte: to } };
  const [totals, byProvider, byDay, byIntent, voice] = await Promise.all([
    AIUsageLog.aggregate([{ $match: match }, { $group: { _id: null, requests: { $sum: 1 }, errors: { $sum: { $cond: ['$success', 0, 1] } }, inputTokens: { $sum: { $ifNull: ['$inputTokens', 0] } }, outputTokens: { $sum: { $ifNull: ['$outputTokens', 0] } }, cost: { $sum: { $ifNull: ['$estimatedCostUsd', 0] } }, avgLatency: { $avg: '$latencyMs' }, avgRetrieval: { $avg: '$retrievalMs' } } }]),
    AIUsageLog.aggregate([{ $match: match }, { $group: { _id: { provider: '$provider', engine: '$engine' }, requests: { $sum: 1 }, tokens: { $sum: { $add: [{ $ifNull: ['$inputTokens', 0] }, { $ifNull: ['$outputTokens', 0] }] } } } }, { $sort: { requests: -1 } }]),
    AIUsageLog.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, requests: { $sum: 1 }, tokens: { $sum: { $add: [{ $ifNull: ['$inputTokens', 0] }, { $ifNull: ['$outputTokens', 0] }] } } } }, { $sort: { _id: 1 } }]),
    AIUsageLog.aggregate([{ $match: match }, { $group: { _id: '$intent', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 15 }]),
    VoiceCommandLog.aggregate([{ $match: match }, { $group: { _id: '$intent', n: { $sum: 1 }, failed: { $sum: { $cond: ['$valid', 0, 1] } } } }, { $sort: { n: -1 } }]),
  ]);
  return { totals: totals[0] || { requests: 0, errors: 0, inputTokens: 0, outputTokens: 0, cost: 0 }, byProvider, byDay, byIntent, voice };
}

async function logs({ page = 1, limit = 50, success }) {
  const filter = {};
  if (success === 'false') filter.success = false;
  const [items, total] = await Promise.all([
    AIUsageLog.find(filter).populate('user', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AIUsageLog.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

/** Assistant replies flagged unanswered or thumbs-down, with the question that triggered them. */
async function questionsNeedingAttention({ type = 'unanswered', page = 1, limit = 50 }) {
  const filter = type === 'feedback' ? { 'feedback.rating': { $in: ['up', 'down'] } } : { unanswered: true };
  const [msgs, total] = await Promise.all([
    AIMessage.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AIMessage.countDocuments(filter),
  ]);
  const items = await Promise.all(msgs.map(async (m) => {
    const q = await AIMessage.findOne({ conversation: m.conversation, role: 'user', createdAt: { $lte: m.createdAt } }).sort({ createdAt: -1 }).select('content').lean();
    return { _id: m._id, conversation: m.conversation, question: q?.content, answer: m.content, feedback: m.feedback, intent: m.intent, engine: m.engine, createdAt: m.createdAt };
  }));
  return { items, pagination: buildPagination(page, limit, total) };
}

module.exports = { getConfig, updateConfig, testConnection, usage, logs, questionsNeedingAttention, isValidId: mongoose.isValidObjectId };
