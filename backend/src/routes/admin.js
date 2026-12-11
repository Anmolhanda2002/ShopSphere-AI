'use strict';
const express = require('express');
const a = require('../utils/asyncHandler');
const validate = require('../middlewares/validate');
const { authenticate, requireStaff, requirePermission: can } = require('../middlewares/auth');
const { imageUpload, csvUpload, documentUpload, verifyFileSignatures } = require('../middlewares/upload');
const v = require('../validators');
const c = require('../controllers/adminController');
const { PERMISSIONS: P } = require('../constants');

/**
 * Admin API. Every route requires an authenticated staff member AND the specific permission —
 * the admin panel's route guards are only a convenience; these checks are the real enforcement.
 */
const r = express.Router();
const { z } = v;
r.use(authenticate, requireStaff);

const id = { params: v.idParam };
const paging = z.object({ page: v.page, limit: v.limit }).passthrough();

// dashboard & reports
r.get('/dashboard', can(P.DASHBOARD_READ), validate({ query: v.admin.dateRange }), a(c.dashboard));
r.get('/reports/sales.csv', can(P.REPORTS_READ), validate({ query: v.admin.dateRange }), a(c.salesReport));
r.get('/reports/inventory', can(P.INVENTORY_READ), a(c.inventoryReport));
r.post('/reports/sales/email', can(P.REPORTS_READ), validate({ body: v.admin.dateRange }), a(c.emailSalesReport));
r.get('/audit-logs', can(P.AUDIT_READ), validate({ query: paging }), a(c.auditLogs));

// uploads
r.post('/uploads/images', can(P.PRODUCTS_WRITE), imageUpload.array('images', 10), verifyFileSignatures, a(c.uploadImages));
r.post('/uploads/content-images', can(P.CONTENT_WRITE), imageUpload.array('images', 10), verifyFileSignatures, a(c.uploadImages));

// products
r.get('/products', can(P.PRODUCTS_READ), validate({ query: paging }), a(c.products));
r.get('/products/export.csv', can(P.PRODUCTS_READ), a(c.exportProducts));
r.get('/products/import-template.csv', can(P.PRODUCTS_WRITE), a(c.productCsvTemplate));
r.post('/products/import', can(P.PRODUCTS_WRITE), csvUpload.single('file'), a(c.importProducts));
r.get('/products/:id', can(P.PRODUCTS_READ), validate(id), a(c.product));
r.post('/products', can(P.PRODUCTS_WRITE), validate({ body: v.admin.product }), a(c.createProduct));
r.patch('/products/:id', can(P.PRODUCTS_WRITE), validate({ ...id, body: v.admin.productUpdate }), a(c.updateProduct));
r.post('/products/:id/duplicate', can(P.PRODUCTS_WRITE), validate(id), a(c.duplicateProduct));
r.delete('/products/:id', can(P.PRODUCTS_DELETE), validate(id), a(c.softDeleteProduct));
r.post('/products/:id/restore', can(P.PRODUCTS_DELETE), validate(id), a(c.restoreProduct));
r.delete('/products/:id/permanent', can(P.PRODUCTS_DELETE), validate(id), a(c.hardDeleteProduct));

// categories & brands
r.get('/categories', can(P.PRODUCTS_READ), a(c.categories));
r.post('/categories', can(P.CATEGORIES_WRITE), validate({ body: v.admin.category }), a(c.createCategory));
r.post('/categories/reorder', can(P.CATEGORIES_WRITE), validate({ body: v.admin.reorder }), a(c.reorderCategories));
r.patch('/categories/:id', can(P.CATEGORIES_WRITE), validate({ ...id, body: v.admin.category.partial() }), a(c.updateCategory));
r.delete('/categories/:id', can(P.CATEGORIES_WRITE), validate(id), a(c.deleteCategory));
r.get('/brands', can(P.PRODUCTS_READ), a(c.brands));
r.post('/brands', can(P.BRANDS_WRITE), validate({ body: v.admin.brand }), a(c.createBrand));
r.patch('/brands/:id', can(P.BRANDS_WRITE), validate({ ...id, body: v.admin.brand.partial() }), a(c.updateBrand));
r.delete('/brands/:id', can(P.BRANDS_WRITE), validate(id), a(c.deleteBrand));

// orders, returns & refunds
r.get('/orders', can(P.ORDERS_READ), validate({ query: paging }), a(c.orders));
r.get('/orders/export.csv', can(P.ORDERS_READ), a(c.exportOrders));
r.get('/orders/:id', can(P.ORDERS_READ), a(c.order));
r.get('/orders/:id/invoice', can(P.ORDERS_READ), validate(id), a(c.invoice));
r.patch('/orders/:id/status', can(P.ORDERS_WRITE), validate({ ...id, body: v.admin.orderStatus }), a(c.updateOrderStatus));
r.post('/orders/:id/tracking', can(P.ORDERS_WRITE), validate({ ...id, body: v.admin.tracking }), a(c.addTracking));
r.post('/orders/:id/cancel', can(P.ORDERS_WRITE), validate({ ...id, body: v.admin.cancel }), a(c.cancelOrder));
r.post('/orders/:id/refund', can(P.ORDERS_REFUND), validate({ ...id, body: v.admin.refund }), a(c.refundOrder));
r.get('/returns', can(P.ORDERS_READ), validate({ query: paging }), a(c.returns));
r.post('/returns/:id/decision', can(P.ORDERS_WRITE), validate({ ...id, body: v.admin.returnDecision }), a(c.decideReturn));

// inventory
r.get('/inventory', can(P.INVENTORY_READ), validate({ query: paging }), a(c.inventory));
r.get('/inventory/low-stock', can(P.INVENTORY_READ), a(c.lowStock));
r.get('/inventory/movements', can(P.INVENTORY_READ), validate({ query: paging }), a(c.movements));
r.post('/inventory/adjust', can(P.INVENTORY_WRITE), validate({ body: v.admin.stockAdjust }), a(c.adjustStock));
r.put('/inventory/variants/:sku', can(P.INVENTORY_WRITE), validate({ params: z.object({ sku: z.string().regex(/^[A-Za-z0-9-]{3,60}$/) }), body: v.admin.inventoryMeta }), a(c.updateInventoryMeta));

// customers
r.get('/customers', can(P.CUSTOMERS_READ), validate({ query: paging }), a(c.customers));
r.get('/customers/:id', can(P.CUSTOMERS_READ), validate(id), a(c.customer));
r.patch('/customers/:id/status', can(P.CUSTOMERS_WRITE), validate({ ...id, body: v.admin.customerStatus }), a(c.setCustomerStatus));
r.post('/customers/:id/notes', can(P.CUSTOMERS_READ), validate({ ...id, body: v.admin.note }), a(c.addCustomerNote));

// coupons & promotions
r.get('/coupons', can(P.COUPONS_WRITE), validate({ query: paging }), a(c.coupons));
r.post('/coupons', can(P.COUPONS_WRITE), validate({ body: v.admin.coupon }), a(c.createCoupon));
r.patch('/coupons/:id', can(P.COUPONS_WRITE), validate({ ...id, body: v.admin.coupon.partial() }), a(c.updateCoupon));
r.delete('/coupons/:id', can(P.COUPONS_WRITE), validate(id), a(c.deleteCoupon));
r.get('/promotions', can(P.COUPONS_WRITE), validate({ query: paging }), a(c.promotions));
r.post('/promotions', can(P.COUPONS_WRITE), validate({ body: v.admin.promotion }), a(c.createPromotion));
r.patch('/promotions/:id', can(P.COUPONS_WRITE), validate({ ...id, body: z.object({ name: z.string().max(100).optional(), description: z.string().max(300).optional(), bannerText: z.string().max(120).optional(), discountPercent: z.number().int().min(1).max(90).optional(), startsAt: z.coerce.date().optional(), endsAt: z.coerce.date().optional() }) }), a(c.updatePromotion));
r.post('/promotions/:id/cancel', can(P.COUPONS_WRITE), validate(id), a(c.cancelPromotion));
r.post('/notifications/broadcast-offer', can(P.COUPONS_WRITE), validate({ body: v.admin.broadcast }), a(c.broadcastOffer));

// content
r.get('/content', can(P.CONTENT_WRITE), a(c.contentBlocks));
r.put('/content/:kind/:key', can(P.CONTENT_WRITE), validate({ params: v.admin.contentKey, body: v.admin.contentBlock }), a(c.upsertContent));
r.delete('/content/:id', can(P.CONTENT_WRITE), validate(id), a(c.deleteContent));
r.post('/content/sections/reorder', can(P.CONTENT_WRITE), validate({ body: v.admin.reorder }), a(c.reorderSections));
r.get('/banners', can(P.CONTENT_WRITE), a(c.banners));
r.post('/banners', can(P.CONTENT_WRITE), validate({ body: v.admin.banner }), a(c.createBanner));
r.patch('/banners/:id', can(P.CONTENT_WRITE), validate({ ...id, body: v.admin.banner.partial() }), a(c.updateBanner));
r.delete('/banners/:id', can(P.CONTENT_WRITE), validate(id), a(c.deleteBanner));

// reviews moderation
r.get('/reviews', can(P.REVIEWS_MODERATE), validate({ query: paging }), a(c.reviews));
r.patch('/reviews/:id', can(P.REVIEWS_MODERATE), validate({ ...id, body: v.review.moderate }), a(c.moderateReview));

// roles & staff
r.get('/roles', can(P.ROLES_MANAGE), a(c.roles));
r.put('/roles/:key', can(P.ROLES_MANAGE), validate({ params: z.object({ key: z.string().regex(/^[a-z_]{3,30}$/) }), body: v.admin.role }), a(c.updateRole));
r.get('/staff', can(P.ROLES_MANAGE), a(c.staff));
r.post('/staff', can(P.ROLES_MANAGE), validate({ body: v.admin.staff }), a(c.createStaff));
r.patch('/staff/:id', can(P.ROLES_MANAGE), validate({ ...id, body: v.admin.staffUpdate }), a(c.updateStaff));

// AI administration
r.get('/ai/config', can(P.AI_MANAGE), a(c.aiConfig));
r.put('/ai/config', can(P.AI_MANAGE), validate({ body: v.admin.aiConfig }), a(c.updateAiConfig));
r.post('/ai/test', can(P.AI_MANAGE), a(c.aiTest));
r.get('/ai/usage', can(P.AI_MANAGE), validate({ query: v.admin.dateRange }), a(c.aiUsage));
r.get('/ai/logs', can(P.AI_MANAGE), validate({ query: paging }), a(c.aiLogs));
r.get('/ai/questions', can(P.AI_MANAGE), validate({ query: paging }), a(c.aiQuestions));

// knowledge base (RAG)
r.get('/knowledge/documents', can(P.KNOWLEDGE_MANAGE), validate({ query: paging }), a(c.knowledgeDocuments));
r.post('/knowledge/documents', can(P.KNOWLEDGE_MANAGE), documentUpload.single('file'), verifyFileSignatures, a(async (req, res, next) => {
  // multipart uploads carry metadata as text fields; JSON bodies carry an article
  const schema = req.file ? v.admin.knowledgeUploadMeta : v.admin.knowledgeArticle;
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return next(require('../utils/ApiError').badRequest('Validation failed', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
  req.body = parsed.data;
  return c.uploadKnowledge(req, res);
}));
r.get('/knowledge/documents/:id', can(P.KNOWLEDGE_MANAGE), validate(id), a(c.knowledgeDocument));
r.delete('/knowledge/documents/:id', can(P.KNOWLEDGE_MANAGE), validate(id), a(c.deleteKnowledge));
r.post('/knowledge/documents/:id/reindex', can(P.KNOWLEDGE_MANAGE), validate(id), a(c.reindexKnowledge));
r.get('/knowledge/jobs', can(P.KNOWLEDGE_MANAGE), a(c.knowledgeJobs));
r.post('/knowledge/sync', can(P.KNOWLEDGE_MANAGE), a(c.syncKnowledge));
r.post('/knowledge/rebuild', can(P.KNOWLEDGE_MANAGE), a(c.rebuildAllKnowledge));
r.get('/knowledge/search', can(P.KNOWLEDGE_MANAGE), validate({ query: z.object({ q: z.string().min(2).max(300) }) }), a(c.testRetrieval));
r.get('/knowledge/vector-index', can(P.KNOWLEDGE_MANAGE), a(c.vectorIndexInfo));

// support inbox
r.get('/support/agents', can(P.SUPPORT_READ), a(c.agents));
r.get('/support/conversations', can(P.SUPPORT_READ), validate({ query: paging }), a(c.inbox));
r.get('/support/conversations/:id', can(P.SUPPORT_READ), validate(id), a(c.conversation));
r.post('/support/conversations/:id/messages', can(P.SUPPORT_WRITE), validate({ ...id, body: v.support.message }), a(c.reply));
r.patch('/support/conversations/:id', can(P.SUPPORT_WRITE), validate({ ...id, body: v.support.update }), a(c.updateConversation));
r.post('/support/conversations/:id/read', can(P.SUPPORT_READ), validate(id), a(c.markConversationRead));

module.exports = r;
