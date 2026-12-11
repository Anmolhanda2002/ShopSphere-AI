'use strict';
const mongoose = require('mongoose');

/**
 * Vector-indexed knowledge chunk. With VECTOR_DATABASE_PROVIDER=atlas an Atlas Vector Search index
 * named VECTOR_INDEX_NAME must exist on `embedding` (see docs/AI_RAG_ARCHITECTURE.md). With the
 * local provider, exact cosine kNN is computed in-process over the filtered candidate set.
 */
const knowledgeChunkSchema = new mongoose.Schema(
  {
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgeDocument', required: true, index: true },
    sourceType: String,
    sourceId: String,
    title: String,
    category: String,
    chunkIndex: { type: Number, required: true },
    text: { type: String, required: true },
    embedding: { type: [Number], select: false },
    embeddingModel: String,
    dimensions: Number,
    version: { type: Number, default: 1 },
    visibility: { type: String, enum: ['public', 'internal'], default: 'public' },
    allowedRoles: [String],
  },
  { timestamps: true },
);
knowledgeChunkSchema.index({ visibility: 1, embeddingModel: 1 });

module.exports = mongoose.model('KnowledgeChunk', knowledgeChunkSchema);
