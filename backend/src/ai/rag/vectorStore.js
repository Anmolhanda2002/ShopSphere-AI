'use strict';
const env = require('../../config/env');
const KnowledgeChunk = require('../../models/KnowledgeChunk');
const { cosine } = require('../embeddings');

/**
 * Vector store over the KnowledgeChunk collection.
 *  - atlas: MongoDB Atlas Vector Search ($vectorSearch) with metadata pre-filters.
 *  - local: exact k-nearest-neighbour cosine search computed in-process over chunks that pass the
 *    same metadata filters. Suitable for development / small knowledge bases (thousands of chunks).
 * Both are true vector similarity search — neither falls back to keyword matching.
 */
function accessFilter({ user, collections, embeddingModel }) {
  const isStaff = Boolean(user?.isStaff);
  const filter = { embeddingModel };
  if (collections?.length) filter.sourceType = { $in: collections };
  if (!isStaff) filter.visibility = 'public';
  else filter.$or = [{ visibility: 'public' }, { visibility: 'internal', $or: [{ allowedRoles: { $size: 0 } }, { allowedRoles: user.role }] }];
  return filter;
}

async function searchLocal(queryVector, { topK, minScore, ...access }) {
  const candidates = await KnowledgeChunk.find(accessFilter(access)).select('+embedding document sourceType sourceId title category chunkIndex text visibility').lean();
  return candidates
    .map((c) => ({ ...c, score: cosine(queryVector, c.embedding) }))
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ embedding, ...rest }) => rest);
}

async function searchAtlas(queryVector, { topK, minScore, ...access }) {
  const f = accessFilter(access);
  // $vectorSearch filters must reference fields declared as "filter" in the Atlas index definition.
  const filter = { embeddingModel: f.embeddingModel };
  if (f.sourceType) filter.sourceType = f.sourceType;
  if (f.visibility) filter.visibility = f.visibility;
  const rows = await KnowledgeChunk.aggregate([
    { $vectorSearch: { index: env.VECTOR_INDEX_NAME, path: 'embedding', queryVector, numCandidates: Math.max(100, topK * 20), limit: topK * 3, filter } },
    { $project: { embedding: 0, score: { $meta: 'vectorSearchScore' } } },
  ]);
  // Re-apply role access for internal chunks (role arrays are not index filters).
  const allowed = rows.filter((r) => r.visibility === 'public' || (access.user?.isStaff && (!r.allowedRoles?.length || r.allowedRoles.includes(access.user.role))));
  return allowed.filter((r) => r.score >= minScore).slice(0, topK);
}

async function search(queryVector, opts) {
  return env.VECTOR_DATABASE_PROVIDER === 'atlas' ? searchAtlas(queryVector, opts) : searchLocal(queryVector, opts);
}

async function replaceDocumentChunks(doc, chunks, vectors, model) {
  await KnowledgeChunk.deleteMany({ document: doc._id });
  if (!chunks.length) return 0;
  await KnowledgeChunk.insertMany(chunks.map((text, i) => ({
    document: doc._id, sourceType: doc.sourceType, sourceId: doc.sourceId, title: doc.title, category: doc.category, chunkIndex: i, text,
    embedding: vectors[i], embeddingModel: model, dimensions: vectors[i].length, version: doc.version, visibility: doc.visibility, allowedRoles: doc.allowedRoles || [],
  })));
  return chunks.length;
}

async function deleteDocumentChunks(documentId) {
  await KnowledgeChunk.deleteMany({ document: documentId });
}

/** Atlas index definition to create in the Atlas UI / API (documented in AI_RAG_ARCHITECTURE.md). */
function atlasIndexDefinition(dimensions) {
  return {
    name: env.VECTOR_INDEX_NAME,
    type: 'vectorSearch',
    definition: {
      fields: [
        { type: 'vector', path: 'embedding', numDimensions: dimensions, similarity: 'cosine' },
        { type: 'filter', path: 'embeddingModel' },
        { type: 'filter', path: 'visibility' },
        { type: 'filter', path: 'sourceType' },
      ],
    },
  };
}

module.exports = { search, replaceDocumentChunks, deleteDocumentChunks, atlasIndexDefinition, accessFilter };
