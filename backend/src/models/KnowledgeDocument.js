'use strict';
const mongoose = require('mongoose');

const knowledgeDocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    sourceType: {
      type: String,
      enum: ['upload_pdf', 'upload_text', 'article', 'policy', 'faq', 'size_guide', 'warranty', 'support_doc', 'category', 'brand', 'product_catalog'],
      required: true,
    },
    sourceId: String, // e.g. content page slug or category id
    category: { type: String, default: 'general' },
    visibility: { type: String, enum: ['public', 'internal'], default: 'public', index: true },
    allowedRoles: [String], // for internal docs: staff roles allowed to retrieve
    content: { type: String, select: false }, // raw text for articles; uploads are stored in storage
    file: { key: String, url: String, mimeType: String, size: Number, originalName: String },
    status: { type: String, enum: ['pending', 'processing', 'indexed', 'failed'], default: 'pending', index: true },
    version: { type: Number, default: 1 },
    chunkCount: { type: Number, default: 0 },
    embeddingModel: String,
    error: String,
    attempts: { type: Number, default: 0 },
    indexedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('KnowledgeDocument', knowledgeDocumentSchema);
