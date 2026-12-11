'use strict';
const env = require('../../config/env');
const AIConfiguration = require('../../models/AIConfiguration');
const { decrypt } = require('../../utils/crypto');
const openaiCompatible = require('./openaiCompatibleProvider');
const gemini = require('./geminiProvider');
const ollama = require('./ollamaProvider');

const SUPPORTED = ['openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama'];

function build({ provider, model, apiKey, baseUrl }) {
  if (!provider || provider === 'none') return null;
  const timeoutMs = env.AI_TIMEOUT_MS;
  if (provider === 'gemini') return apiKey ? gemini.create({ apiKey, model, timeoutMs }) : null;
  if (provider === 'ollama') return ollama.create({ baseUrl: baseUrl || 'http://127.0.0.1:11434', model, timeoutMs });
  if (['openai-compatible', 'groq', 'openrouter'].includes(provider)) {
    if (!apiKey && provider !== 'openai-compatible') return null;
    return openaiCompatible.create({ name: provider, apiKey, baseUrl, model, timeoutMs });
  }
  return null;
}

/** Loads AI configuration: DB (admin-managed) first, then environment defaults. */
async function loadConfig() {
  let cfg = await AIConfiguration.findOne({ key: 'default' }).select('+apiKeyEncrypted +fallbackApiKeyEncrypted').lean();
  if (!cfg) cfg = { enabled: true, voiceEnabled: true, provider: 'none', temperature: env.AI_TEMPERATURE, maxOutputTokens: env.AI_MAX_TOKENS, rag: { enabled: true, topK: env.RAG_TOP_K, minScore: env.RAG_MIN_SCORE } };
  const useEnv = (!cfg.provider || cfg.provider === 'none') && env.AI_PROVIDER !== 'none';
  return {
    ...cfg,
    provider: useEnv ? env.AI_PROVIDER : cfg.provider,
    model: useEnv ? env.AI_MODEL : cfg.model,
    baseUrl: useEnv ? env.AI_BASE_URL : cfg.baseUrl,
    apiKey: useEnv ? env.AI_API_KEY : decrypt(cfg.apiKeyEncrypted),
    fallbackApiKey: decrypt(cfg.fallbackApiKeyEncrypted),
    temperature: cfg.temperature ?? env.AI_TEMPERATURE,
    maxOutputTokens: cfg.maxOutputTokens ?? env.AI_MAX_TOKENS,
  };
}

/** Returns [primary, fallback?] providers. Fallback is used only when the admin configured one. */
async function getProviders() {
  const cfg = await loadConfig();
  const primary = build({ provider: cfg.provider, model: cfg.model, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl });
  const fallback = cfg.fallbackProvider && cfg.fallbackProvider !== 'none'
    ? build({ provider: cfg.fallbackProvider, model: cfg.fallbackModel, apiKey: cfg.fallbackApiKey, baseUrl: cfg.fallbackBaseUrl })
    : null;
  return { cfg, providers: [primary, fallback].filter(Boolean) };
}

module.exports = { build, loadConfig, getProviders, SUPPORTED };
