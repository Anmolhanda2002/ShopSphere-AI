'use strict';
const crypto = require('crypto');

/**
 * Local, dependency-free embedding model ("local-hash-v1") for development and tests.
 *
 * It is a real fixed-dimension vector embedding — signed feature hashing of word unigrams,
 * word bigrams and character trigrams with sublinear TF weighting and L2 normalisation — and
 * retrieval over it is genuine cosine-similarity vector search. It captures lexical and
 * sub-word similarity (e.g. "refund"/"refunds", "deliver"/"delivery") but NOT deep semantics
 * (e.g. "money back" vs "refund"). For semantic retrieval configure EMBEDDING_PROVIDER as
 * ollama (nomic-embed-text), gemini (text-embedding-004) or an OpenAI-compatible model.
 */
const DIM = 512;
const MODEL = 'local-hash-v1';
const STOP = new Set('a an the and or of to in on for with is are was were be been it its this that these those at by from as i you we they he she our your their my me us can do does did not no yes will would should could may might have has had'.split(' '));

function stem(w) {
  return w.replace(/(ing|edly|edly|ed|es|s|ly)$/i, (m) => (w.length - m.length >= 3 ? '' : m));
}

function tokens(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t && !STOP.has(t)).map(stem);
}

function hash(feature) {
  const h = crypto.createHash('md5').update(feature).digest();
  return { index: h.readUInt32LE(0) % DIM, sign: (h[4] & 1) ? 1 : -1 };
}

function embedOne(text) {
  const vec = new Float64Array(DIM);
  const toks = tokens(text);
  const counts = new Map();
  const add = (f, w) => counts.set(f, (counts.get(f) || 0) + w);
  toks.forEach((t, i) => {
    add(`w:${t}`, 1);
    if (i < toks.length - 1) add(`b:${t}_${toks[i + 1]}`, 0.7);
    const padded = `#${t}#`;
    for (let j = 0; j < padded.length - 2; j += 1) add(`c:${padded.slice(j, j + 3)}`, 0.25);
  });
  for (const [f, c] of counts) {
    const { index, sign } = hash(f);
    vec[index] += sign * (1 + Math.log(c));
  }
  let norm = 0;
  for (let i = 0; i < DIM; i += 1) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Math.round((v / norm) * 1e6) / 1e6);
}

module.exports = {
  name: 'local',
  model: MODEL,
  dimensions: DIM,
  async embed(texts) { return texts.map(embedOne); },
};
