'use strict';
const mongoose = require('mongoose');
const analyticsService = require('../services/analyticsService');
const productService = require('../services/productService');
const categoryService = require('../services/categoryService');
const brandService = require('../services/brandService');
const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');
const inventoryService = require('../services/inventoryService');
const userService = require('../services/userService');
const couponService = require('../services/couponService');
const promotionService = require('../services/promotionService');
const contentService = require('../services/contentService');
const reviewService = require('../services/reviewService');
const roleService = require('../services/roleService');
const supportService = require('../services/supportService');
const notificationService = require('../services/notificationService');
const aiAdminService = require('../services/aiAdminService');
const ingestion = require('../ai/rag/ingestionService');
const retrievalService = require('../ai/rag/retrievalService');
const { atlasIndexDefinition } = require('../ai/rag/vectorStore');
const { getEmbedder } = require('../ai/embeddings');
const audit = require('../services/auditService');
const AuditLog = require('../models/AuditLog');
const Order = require('../models/Order');
const { uploadFile } = require('../integrations/storage');
const { ALL_PERMISSIONS, ROLE_DEFINITIONS } = require('../constants');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/apiResponse');
const { buildPagination } = require('../utils/pagination');

const pg = (q) => ({ page: Number(q.page) || 1, limit: Math.min(100, Number(q.limit) || 25) });
const csv = (res, name, body) => res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }).send(body);

module.exports = {
  // ---- dashboard & reports ----
  async dashboard(req, res) { ok(res, await analyticsService.dashboard(req.query)); },
  async salesReport(req, res) { csv(res, `sales-${Date.now()}.csv`, await analyticsService.salesReportCsv(req.query)); },
  async inventoryReport(req, res) { ok(res, await inventoryService.movementReport(req.query)); },
  async emailSalesReport(req, res) {
    const { queueReport } = require('../jobs/scheduler');
    await queueReport({ userId: req.user.id, ...req.body });
    ok(res, null, 'Report is being generated and will be emailed to you');
  },

  // ---- uploads ----
  async uploadImages(req, res) {
    if (!req.files?.length) throw ApiError.badRequest('No images uploaded');
    const folder = ['products', 'categories', 'brands', 'banners'].includes(req.query.folder) ? req.query.folder : 'products';
    created(res, await Promise.all(req.files.map((f) => uploadFile(f, folder))), 'Uploaded');
  },

  // ---- products ----
  async products(req, res) { const r = await productService.adminList(req.query); ok(res, r.items, 'Products', { pagination: r.pagination }); },
  async product(req, res) { ok(res, await productService.adminGet(req.params.id)); },
  async createProduct(req, res) {
    const p = await productService.create(req.body, req.user);
    await audit.record(req, 'product.create', { entityType: 'Product', entityId: p._id, summary: p.name });
    created(res, p, 'Product created');
  },
  async updateProduct(req, res) {
    const p = await productService.update(req.params.id, req.body, req.user);
    await audit.record(req, 'product.update', { entityType: 'Product', entityId: p._id, summary: p.name, changes: Object.fromEntries(Object.keys(req.body).map((k) => [k, true])) });
    ok(res, p, 'Product updated');
  },
  async softDeleteProduct(req, res) { const p = await productService.softDelete(req.params.id, req.user); await audit.record(req, 'product.soft_delete', { entityType: 'Product', entityId: p._id, summary: p.name }); ok(res, p, 'Product moved to trash'); },
  async restoreProduct(req, res) { const p = await productService.restore(req.params.id, req.user); await audit.record(req, 'product.restore', { entityType: 'Product', entityId: p._id }); ok(res, p, 'Product restored'); },
  async hardDeleteProduct(req, res) { await productService.hardDelete(req.params.id); await audit.record(req, 'product.delete', { entityType: 'Product', entityId: req.params.id }); ok(res, null, 'Product permanently deleted'); },
  async duplicateProduct(req, res) { const p = await productService.duplicate(req.params.id, req.user); await audit.record(req, 'product.duplicate', { entityType: 'Product', entityId: p._id }); created(res, p, 'Product duplicated as draft'); },
  async importProducts(req, res) {
    if (!req.file) throw ApiError.badRequest('CSV file is required');
    const r = await productService.importCsv(req.file.buffer, req.user);
    await audit.record(req, 'product.import', { entityType: 'Product', summary: `${r.created} created, ${r.updated} updated, ${r.failed} failed` });
    ok(res, r, 'Import finished');
  },
  async exportProducts(req, res) { csv(res, `products-${Date.now()}.csv`, await productService.exportCsv(req.query)); },
  async productCsvTemplate(_req, res) { csv(res, 'products-template.csv', `${productService.CSV_COLUMNS.join(',')}\nMen's Linen Shirt,UE-LIN-001,urbanedge,shirts,men,Breathable linen shirt,Long description,1299,1999,20,S|M|L,White|Blue,https://picsum.photos/seed/x/800/800,linen|summer,material:Linen;fit:Regular,active,false,false\n`); },

  // ---- categories & brands ----
  async categories(_req, res) { ok(res, await categoryService.getTree({ includeInactive: true })); },
  async createCategory(req, res) { const c = await categoryService.create(req.body); await audit.record(req, 'category.create', { entityType: 'Category', entityId: c._id, summary: c.name }); created(res, c, 'Category created'); },
  async updateCategory(req, res) { const c = await categoryService.update(req.params.id, req.body); await audit.record(req, 'category.update', { entityType: 'Category', entityId: c._id, summary: c.name }); ok(res, c, 'Category updated'); },
  async deleteCategory(req, res) { await categoryService.remove(req.params.id); await audit.record(req, 'category.delete', { entityType: 'Category', entityId: req.params.id }); ok(res, null, 'Category deleted'); },
  async reorderCategories(req, res) { await categoryService.reorder(req.body.items); ok(res, null, 'Order saved'); },
  async brands(req, res) { const r = await brandService.list({ q: req.query.q, includeInactive: true, ...pg(req.query), limit: Math.min(200, Number(req.query.limit) || 100) }); ok(res, r.items, 'Brands', { pagination: r.pagination }); },
  async createBrand(req, res) { const b = await brandService.create(req.body); await audit.record(req, 'brand.create', { entityType: 'Brand', entityId: b._id, summary: b.name }); created(res, b, 'Brand created'); },
  async updateBrand(req, res) { const b = await brandService.update(req.params.id, req.body); await audit.record(req, 'brand.update', { entityType: 'Brand', entityId: b._id, summary: b.name }); ok(res, b, 'Brand updated'); },
  async deleteBrand(req, res) { await brandService.remove(req.params.id); await audit.record(req, 'brand.delete', { entityType: 'Brand', entityId: req.params.id }); ok(res, null, 'Brand deleted'); },

  // ---- orders ----
  async orders(req, res) { const r = await orderService.adminList(req.query); ok(res, r.items, 'Orders', { pagination: r.pagination }); },
  async order(req, res) { ok(res, await orderService.adminGet(req.params.id)); },
  async updateOrderStatus(req, res) {
    const o = await orderService.adminUpdateStatus(req.params.id, req.body, req.user);
    await audit.record(req, 'order.status', { entityType: 'Order', entityId: o._id, summary: `${o.orderNumber} -> ${req.body.status}`, changes: { status: req.body.status, reason: req.body.reason } });
    ok(res, o, 'Status updated');
  },
  async addTracking(req, res) {
    const o = await orderService.adminAddTracking(req.params.id, req.body, req.user);
    await audit.record(req, 'order.tracking', { entityType: 'Order', entityId: o._id, summary: `${o.orderNumber} ${req.body.carrier} ${req.body.trackingNumber}` });
    ok(res, o, 'Tracking saved');
  },
  async cancelOrder(req, res) {
    const o = await orderService.adminCancel(req.params.id, req.body.reason, req.user);
    await audit.record(req, 'order.cancel', { entityType: 'Order', entityId: o._id, summary: o.orderNumber, changes: { reason: req.body.reason } });
    ok(res, o, 'Order cancelled');
  },
  async refundOrder(req, res) {
    const o = await Order.findById(req.params.id);
    if (!o) throw ApiError.notFound('Order not found');
    const r = await paymentService.refundOrder(o, { amount: req.body.amount, reason: req.body.reason, actor: req.user });
    await audit.record(req, 'order.refund', { entityType: 'Order', entityId: o._id, summary: `${o.orderNumber} refund ${req.body.amount || 'full'}` });
    ok(res, r, 'Refund initiated');
  },
  async invoice(req, res) {
    const html = await orderService.invoiceHtml(req.params.id, { isStaff: true });
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'").type('html').send(html);
  },
  async exportOrders(req, res) { csv(res, `orders-${Date.now()}.csv`, await orderService.exportCsv(req.query)); },
  async returns(req, res) { const r = await orderService.adminListReturns({ status: req.query.status, ...pg(req.query) }); ok(res, r.items, 'Returns', { pagination: r.pagination }); },
  async decideReturn(req, res) {
    const r = await orderService.adminDecideReturn(req.params.id, { decision: req.body.decision === 'approve' ? 'approve' : 'reject', note: req.body.note, refund: req.body.refund !== false }, req.user);
    await audit.record(req, `return.${req.body.decision}`, { entityType: 'ReturnRequest', entityId: r._id });
    ok(res, r, `Return ${req.body.decision === 'approve' ? 'approved' : 'rejected'}`);
  },

  // ---- inventory ----
  async inventory(req, res) { const r = await inventoryService.listVariants({ q: req.query.q, status: req.query.status, ...pg(req.query) }); ok(res, r.items, 'Inventory', { pagination: r.pagination }); },
  async adjustStock(req, res) {
    const { productId, variantSku, delta, type, reason, reference, unitCost } = req.body;
    const r = await inventoryService.adjust({ productId, variantSku, delta, type, reason, reference, unitCost }, req.user);
    await audit.record(req, 'inventory.adjust', { entityType: 'Product', entityId: productId, summary: `${variantSku} ${delta > 0 ? '+' : ''}${delta} (${reason})` });
    ok(res, r, 'Stock updated');
  },
  async updateInventoryMeta(req, res) { ok(res, await inventoryService.updateVariantMeta(req.params.sku.toUpperCase(), req.body), 'Inventory settings saved'); },
  async movements(req, res) { const r = await inventoryService.movements({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'Stock movements', { pagination: r.pagination }); },
  async lowStock(_req, res) { ok(res, await inventoryService.findLowStock()); },

  // ---- customers ----
  async customers(req, res) { const r = await userService.adminListCustomers({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'Customers', { pagination: r.pagination }); },
  async customer(req, res) { ok(res, await userService.adminGetCustomer(req.params.id)); },
  async setCustomerStatus(req, res) {
    const r = await userService.adminSetStatus(req.params.id, req.body.status);
    await audit.record(req, `customer.${req.body.status === 'blocked' ? 'block' : 'unblock'}`, { entityType: 'User', entityId: req.params.id });
    ok(res, r, 'Customer updated');
  },
  async addCustomerNote(req, res) { ok(res, await userService.adminAddNote(req.params.id, req.body.text, req.user), 'Note added'); },

  // ---- coupons & promotions ----
  async coupons(req, res) { const r = await couponService.adminList({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'Coupons', { pagination: r.pagination }); },
  async createCoupon(req, res) { const c = await couponService.create(req.body, req.user); await audit.record(req, 'coupon.create', { entityType: 'Coupon', entityId: c._id, summary: c.code }); created(res, c, 'Coupon created'); },
  async updateCoupon(req, res) { const c = await couponService.update(req.params.id, req.body); await audit.record(req, 'coupon.update', { entityType: 'Coupon', entityId: c._id, summary: c.code }); ok(res, c, 'Coupon updated'); },
  async deleteCoupon(req, res) { const r = await couponService.remove(req.params.id); await audit.record(req, 'coupon.delete', { entityType: 'Coupon', entityId: req.params.id }); ok(res, r, r.deactivated ? 'Coupon was used before, so it was deactivated' : 'Coupon deleted'); },
  async promotions(req, res) { const r = await promotionService.list({ status: req.query.status, ...pg(req.query) }); ok(res, r.items, 'Promotions', { pagination: r.pagination }); },
  async createPromotion(req, res) { const p = await promotionService.create(req.body); await audit.record(req, 'promotion.create', { entityType: 'Promotion', entityId: p._id, summary: p.name }); created(res, p, 'Promotion scheduled'); },
  async updatePromotion(req, res) { ok(res, await promotionService.update(req.params.id, req.body), 'Promotion updated'); },
  async cancelPromotion(req, res) { const p = await promotionService.cancel(req.params.id); await audit.record(req, 'promotion.cancel', { entityType: 'Promotion', entityId: p._id }); ok(res, p, 'Promotion cancelled'); },
  async broadcastOffer(req, res) { const n = await notificationService.broadcastOffer(req.body); await audit.record(req, 'notification.broadcast', { summary: req.body.title }); ok(res, { recipients: n }, 'Offer sent'); },

  // ---- content ----
  async contentBlocks(req, res) { ok(res, await contentService.adminList(req.query.kind)); },
  async upsertContent(req, res) {
    const b = await contentService.upsertBlock(req.params.kind, req.params.key, req.body, req.user);
    await audit.record(req, 'content.update', { entityType: 'ContentBlock', entityId: b._id, summary: `${req.params.kind}:${req.params.key}` });
    if (req.params.kind === 'page') ingestion.syncBuiltInSources(req.user).catch(() => {}); // keep the knowledge base in sync with policy pages
    ok(res, b, 'Content saved');
  },
  async deleteContent(req, res) { await contentService.deleteBlock(req.params.id); await audit.record(req, 'content.delete', { entityType: 'ContentBlock', entityId: req.params.id }); ok(res, null, 'Deleted'); },
  async reorderSections(req, res) { await contentService.reorderSections(req.body.items); ok(res, null, 'Order saved'); },
  async banners(_req, res) { ok(res, await contentService.listBanners()); },
  async createBanner(req, res) { created(res, await contentService.createBanner(req.body), 'Banner created'); },
  async updateBanner(req, res) { ok(res, await contentService.updateBanner(req.params.id, req.body), 'Banner updated'); },
  async deleteBanner(req, res) { await contentService.deleteBanner(req.params.id); ok(res, null, 'Banner deleted'); },

  // ---- reviews ----
  async reviews(req, res) { const r = await reviewService.adminList({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'Reviews', { pagination: r.pagination }); },
  async moderateReview(req, res) { const r = await reviewService.moderate(req.params.id, req.body); await audit.record(req, `review.${req.body.status}`, { entityType: 'Review', entityId: r._id }); ok(res, r, 'Review updated'); },

  // ---- roles & staff ----
  async roles(_req, res) { ok(res, { roles: await roleService.listRoles(), permissions: ALL_PERMISSIONS, definitions: ROLE_DEFINITIONS }); },
  async updateRole(req, res) {
    const r = await roleService.updateRolePermissions(req.params.key, req.body.permissions);
    await audit.record(req, 'role.update', { entityType: 'Role', entityId: req.params.key, changes: { permissions: req.body.permissions } });
    ok(res, r, 'Role updated');
  },
  async staff(_req, res) { ok(res, await userService.listStaff()); },
  async createStaff(req, res) { const u = await userService.createStaff(req.body); await audit.record(req, 'staff.create', { entityType: 'User', entityId: u._id, summary: `${u.email} (${u.role})` }); created(res, u, 'Staff member created'); },
  async updateStaff(req, res) { const u = await userService.updateStaff(req.params.id, req.body, req.user); await audit.record(req, 'staff.update', { entityType: 'User', entityId: u._id, changes: req.body }); ok(res, u, 'Staff member updated'); },
  async auditLogs(req, res) {
    const { page, limit } = pg(req.query);
    const filter = {};
    if (req.query.action) filter.action = new RegExp(`^${String(req.query.action).replace(/[^a-z._]/gi, '')}`);
    if (req.query.actor && mongoose.isValidObjectId(req.query.actor)) filter.actor = req.query.actor;
    const [items, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), AuditLog.countDocuments(filter)]);
    ok(res, items, 'Audit logs', { pagination: buildPagination(page, limit, total) });
  },

  // ---- AI administration ----
  async aiConfig(_req, res) { ok(res, await aiAdminService.getConfig()); },
  async updateAiConfig(req, res) {
    const r = await aiAdminService.updateConfig(req.body, req.user);
    await audit.record(req, 'ai.config.update', { entityType: 'AIConfiguration', changes: Object.fromEntries(Object.keys(req.body).map((k) => [k, true])) });
    ok(res, r, 'AI settings saved');
  },
  async aiTest(_req, res) { ok(res, await aiAdminService.testConnection()); },
  async aiUsage(req, res) { const { from, to } = analyticsService.resolveRange(req.query); ok(res, await aiAdminService.usage({ from, to })); },
  async aiLogs(req, res) { const r = await aiAdminService.logs({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'AI logs', { pagination: r.pagination }); },
  async aiQuestions(req, res) { const r = await aiAdminService.questionsNeedingAttention({ type: req.query.type, ...pg(req.query) }); ok(res, r.items, 'Questions', { pagination: r.pagination }); },

  // ---- knowledge base (RAG) ----
  async knowledgeDocuments(req, res) { const r = await ingestion.list({ ...req.query, ...pg(req.query) }); ok(res, r.items, 'Documents', { pagination: r.pagination }); },
  async knowledgeDocument(req, res) { ok(res, await ingestion.get(req.params.id)); },
  async uploadKnowledge(req, res) {
    let doc;
    if (req.file) doc = await ingestion.createFromUpload(req.file, req.body, req.user);
    else if (req.body?.content) doc = await ingestion.createArticle(req.body, req.user);
    else throw ApiError.badRequest('Upload a PDF/text file or provide article content');
    await audit.record(req, 'knowledge.create', { entityType: 'KnowledgeDocument', entityId: doc._id, summary: doc.title });
    created(res, doc, 'Document queued for indexing');
  },
  async deleteKnowledge(req, res) { await ingestion.remove(req.params.id); await audit.record(req, 'knowledge.delete', { entityType: 'KnowledgeDocument', entityId: req.params.id }); ok(res, null, 'Document deleted'); },
  async reindexKnowledge(req, res) { ok(res, await ingestion.reindex(req.params.id), 'Reindex queued'); },
  async knowledgeJobs(_req, res) { ok(res, await ingestion.jobs()); },
  async syncKnowledge(req, res) { ok(res, await ingestion.syncBuiltInSources(req.user), 'Built-in sources synced'); },
  async rebuildAllKnowledge(req, res) {
    const KnowledgeDocument = require('../models/KnowledgeDocument');
    const docs = await KnowledgeDocument.find().select('_id').lean();
    for (const d of docs) await ingestion.reindex(d._id); // eslint-disable-line no-await-in-loop
    await audit.record(req, 'knowledge.rebuild', { summary: `${docs.length} documents` });
    ok(res, { queued: docs.length }, 'Rebuild queued');
  },
  async testRetrieval(req, res) { ok(res, await retrievalService.retrieve(String(req.query.q || '').slice(0, 300), { user: req.user })); },
  async vectorIndexInfo(_req, res) { const e = getEmbedder(); const [v] = await e.embed(['dimension probe']); ok(res, { embedder: { provider: e.name, model: e.model, dimensions: v.length }, atlasIndexDefinition: atlasIndexDefinition(v.length) }); },

  // ---- support inbox ----
  async inbox(req, res) { const r = await supportService.inbox({ ...req.query, me: req.user.id, ...pg(req.query) }); ok(res, r.items, 'Conversations', { pagination: r.pagination }); },
  async conversation(req, res) { ok(res, await supportService.getMessages(req.user, req.params.id, req.query)); },
  async reply(req, res) { created(res, await supportService.sendMessage(req.user, req.params.id, req.body), 'Sent'); },
  async updateConversation(req, res) { ok(res, await supportService.staffUpdate(req.user, req.params.id, req.body), 'Conversation updated'); },
  async markConversationRead(req, res) { ok(res, await supportService.markRead(req.user, req.params.id)); },
  async agents(_req, res) { ok(res, await supportService.listAgents()); },
};
