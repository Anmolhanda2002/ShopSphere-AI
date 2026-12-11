'use strict';
const env = require('../../config/env');
const local = require('./localHashEmbedder');
const openaiCompatible = require('../providers/openaiCompatibleProvider');
const gemini = require('../providers/geminiProvider');
const ollama = require('../providers/ollamaProvider');

/**
 * Embedding provider selected by EMBEDDING_PROVIDER. The model name is stored on every chunk so that
 * retrieval only compares vectors produced by the same model (changing models requires a reindex).
 */
let cached;
function getEmbedder() {
  if (cached) return cached;
  const p = env.EMBEDDING_PROVIDER;
  if (p === 'local') cached = local;
  else if (p === 'ollama') {
    const model = env.EMBEDDING_MODEL || 'nomic-embed-text';
    const prov = ollama.create({ baseUrl: env.EMBEDDING_BASE_URL || env.AI_BASE_URL || 'http://127.0.0.1:11434', embeddingModel: model });
    cached = { name: 'ollama', model, embed: (t) => prov.generateEmbedding(t) };
  } else if (p === 'gemini') {
    const model = env.EMBEDDING_MODEL || 'text-embedding-004';
    const prov = gemini.create({ apiKey: env.EMBEDDING_API_KEY || env.AI_API_KEY, embeddingModel: model });
    cached = { name: 'gemini', model, embed: (t) => prov.generateEmbedding(t) };
  } else {
    const model = env.EMBEDDING_MODEL || 'text-embedding-3-small';
    const prov = openaiCompatible.create({ name: 'openai-compatible', apiKey: env.EMBEDDING_API_KEY || env.AI_API_KEY, baseUrl: env.EMBEDDING_BASE_URL, embeddingModel: model });
    cached = { name: 'openai-compatible', model, embed: (t) => prov.generateEmbedding(t) };
  }
  return cached;
}

/** Embeds texts in batches. */
async function embedTexts(texts, batchSize = 32) {
  const embedder = getEmbedder();
  const out = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    // eslint-disable-next-line no-await-in-loop
    const vectors = await embedder.embed(texts.slice(i, i + batchSize));
    out.push(...vectors);
  }
  return { vectors: out, model: embedder.model };
}

function cosine(a, b) {
  let dot = 0; let na = 0; let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

module.exports = { getEmbedder, embedTexts, cosine, resetEmbedder: () => { cached = undefined; } };
