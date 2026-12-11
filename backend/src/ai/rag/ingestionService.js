'use strict';
const logger = require('../../config/logger');
const KnowledgeDocument = require('../../models/KnowledgeDocument');
const ContentBlock = require('../../models/ContentBlock');
const Category = require('../../models/Category');
const Brand = require('../../models/Brand');
const ApiError = require('../../utils/ApiError');
const { createQueue } = require('../../queues/queueFactory');
const { getStorage } = require('../../integrations/storage');
const { extractText, normalizeText, chunkText } = require('./textProcessing');
const { embedTexts } = require('../embeddings');
const vectorStore = require('./vectorStore');
const { buildPagination } = require('../../utils/pagination');

/**
 * RAG ingestion pipeline (runs in the background queue, never inside the HTTP request):
 *   validate -> extract -> normalise -> chunk -> embed -> store vectors -> mark indexed
 * Failures are recorded on the document and retried by the queue with exponential backoff.
 */
async function processDocument(job) {
  const { documentId } = job.data;
  const doc = await KnowledgeDocument.findById(documentId).select('+content');
  if (!doc) return;
  doc.status = 'processing';
  doc.attempts += 1;
  doc.error = undefined;
  await doc.save();
  try {
    let raw;
    if (doc.content) raw = doc.content;
    else if (doc.file?.key) raw = await extractText(await getStorage().get(doc.file.key), doc.file.mimeType, doc.file.originalName);
    else throw new Error('Document has no content');
    const text = normalizeText(raw);
    if (text.length < 20) throw new Error('No extractable text found in document');
    const chunks = chunkText(text, { title: doc.title });
    if (chunks.length > 2000) throw new Error('Document too large (more than 2000 chunks)');
    const { vectors, model } = await embedTexts(chunks);
    const count = await vectorStore.replaceDocumentChunks(doc, chunks, vectors, model);
    doc.status = 'indexed';
    doc.chunkCount = count;
    doc.embeddingModel = model;
    doc.indexedAt = new Date();
    await doc.save();
    logger.info({ documentId, chunks: count }, 'Knowledge document indexed');
  } catch (err) {
    doc.status = 'failed';
    doc.error = err.message.slice(0, 500);
    await doc.save();
    throw err; // let the queue retry
  }
}

const queue = createQueue('rag-ingestion', processDocument, { attempts: 3, backoffMs: 3000, concurrency: 2 });

async function enqueue(documentId) {
  await KnowledgeDocument.updateOne({ _id: documentId }, { status: 'pending' });
  await queue.add('index-document', { documentId: String(documentId) }, { jobId: `doc-${documentId}-${Date.now()}` });
}

async function createFromUpload(file, meta, actor) {
  const { uploadFile } = require('../../integrations/storage');
  // Extraction is attempted up-front only to validate the file type cheaply; heavy work is queued.
  if (file.mimetype === 'application/pdf' && file.buffer.subarray(0, 5).toString() !== '%PDF-') throw ApiError.badRequest('Invalid PDF file');
  const stored = await uploadFile(file, 'knowledge');
  const doc = await KnowledgeDocument.create({
    title: meta.title || file.originalname.replace(/\.[^.]+$/, ''),
    sourceType: file.mimetype === 'application/pdf' ? 'upload_pdf' : 'upload_text',
    category: meta.category || 'general',
    visibility: meta.visibility || 'public',
    allowedRoles: meta.allowedRoles || [],
    file: { key: stored.key, url: stored.url, mimeType: stored.mimeType, size: stored.size, originalName: stored.originalName },
    createdBy: actor?._id,
  });
  await enqueue(doc._id);
  return doc;
}

async function createArticle({ title, content, sourceType = 'article', category, visibility = 'public', allowedRoles = [], sourceId }, actor) {
  const doc = await KnowledgeDocument.create({ title, content, sourceType, category, visibility, allowedRoles, sourceId, createdBy: actor?._id });
  await enqueue(doc._id);
  return doc;
}

async function reindex(id) {
  const doc = await KnowledgeDocument.findById(id);
  if (!doc) throw ApiError.notFound('Document not found');
  doc.version += 1;
  doc.attempts = 0;
  await doc.save();
  await enqueue(doc._id);
  return doc;
}

async function remove(id) {
  const doc = await KnowledgeDocument.findById(id);
  if (!doc) throw ApiError.notFound('Document not found');
  await vectorStore.deleteDocumentChunks(doc._id);
  if (doc.file?.key) await getStorage().remove(doc.file.key).catch(() => {});
  await doc.deleteOne();
}

async function list({ status, sourceType, visibility, page = 1, limit = 25 }) {
  const filter = {};
  if (status) filter.status = status;
  if (sourceType) filter.sourceType = sourceType;
  if (visibility) filter.visibility = visibility;
  const [items, total] = await Promise.all([
    KnowledgeDocument.find(filter).populate('createdBy', 'name').sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    KnowledgeDocument.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function get(id) {
  const doc = await KnowledgeDocument.findById(id).select('+content').lean();
  if (!doc) throw ApiError.notFound('Document not found');
  const KnowledgeChunk = require('../../models/KnowledgeChunk');
  const chunks = await KnowledgeChunk.find({ document: id }).select('chunkIndex text embeddingModel dimensions').sort({ chunkIndex: 1 }).limit(50).lean();
  return { ...doc, chunks };
}

async function jobs() {
  const [stats, counts, failed] = await Promise.all([
    queue.getStats(),
    KnowledgeDocument.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    KnowledgeDocument.find({ status: 'failed' }).select('title error attempts updatedAt sourceType').sort({ updatedAt: -1 }).limit(50).lean(),
  ]);
  return { queue: stats, documentsByStatus: Object.fromEntries(counts.map((c) => [c._id, c.n])), failedDocuments: failed };
}

/**
 * Syncs built-in knowledge sources (CMS policy pages, FAQs, size guides, category and brand
 * descriptions) into the knowledge base. Each source maps to one document keyed by sourceId.
 */
async function syncBuiltInSources(actor) {
  const pages = await ContentBlock.find({ kind: 'page', isActive: true }).lean();
  const typeFor = (key) => (/faq/.test(key) ? 'faq' : /size/.test(key) ? 'size_guide' : /warranty/.test(key) ? 'warranty' : /support|help/.test(key) ? 'support_doc' : 'policy');
  const sources = pages.map((p) => ({ sourceId: `page:${p.key}`, title: p.title, content: p.body, sourceType: typeFor(p.key), category: 'policy' }));
  const cats = await Category.find({ isActive: true, description: { $exists: true, $ne: '' } }).select('name description slug').lean();
  if (cats.length) sources.push({ sourceId: 'catalog:categories', title: 'Product categories', sourceType: 'category', category: 'catalog', content: cats.map((c) => `## ${c.name}\n\n${c.description}`).join('\n\n') });
  const brands = await Brand.find({ isActive: true, description: { $exists: true, $ne: '' } }).select('name description').lean();
  if (brands.length) sources.push({ sourceId: 'catalog:brands', title: 'Brands we carry', sourceType: 'brand', category: 'catalog', content: brands.map((b) => `## ${b.name}\n\n${b.description}`).join('\n\n') });
  let queued = 0;
  for (const s of sources) {
    if (!s.content) continue;
    // eslint-disable-next-line no-await-in-loop
    const existing = await KnowledgeDocument.findOne({ sourceId: s.sourceId }).select('+content');
    if (existing && existing.content === s.content && existing.status === 'indexed') continue;
    if (existing) {
      Object.assign(existing, { title: s.title, content: s.content, sourceType: s.sourceType, version: existing.version + 1 });
      // eslint-disable-next-line no-await-in-loop
      await existing.save();
      // eslint-disable-next-line no-await-in-loop
      await enqueue(existing._id);
    } else {
      // eslint-disable-next-line no-await-in-loop
      await createArticle({ ...s, visibility: 'public' }, actor);
    }
    queued += 1;
  }
  return { sources: sources.length, queued };
}

module.exports = { processDocument, enqueue, createFromUpload, createArticle, reindex, remove, list, get, jobs, syncBuiltInSources, queue };
