'use strict';
const productSearchService = require('../services/productSearchService');
const productService = require('../services/productService');
const recommendationService = require('../services/recommendationService');
const categoryService = require('../services/categoryService');
const brandService = require('../services/brandService');
const reviewService = require('../services/reviewService');
const shipping = require('../integrations/shipping/shippingService');
const { ok } = require('../utils/apiResponse');

module.exports = {
  async listProducts(req, res) {
    const { page = 1, limit = 24, facets, ...filters } = req.query;
    const r = await productSearchService.search(filters, { page: Number(page), limit: Number(limit), includeFacets: Boolean(facets), userId: req.user?.id });
    ok(res, { products: r.products, facets: r.facets, appliedFilters: r.appliedFilters }, 'Products fetched successfully', { pagination: r.pagination, meta: r.meta });
  },
  async search(req, res) {
    const { page = 1, limit = 24, facets, ...filters } = req.query;
    const r = await productSearchService.search(filters, { page: Number(page), limit: Number(limit), includeFacets: facets !== false, userId: req.user?.id });
    ok(res, { products: r.products, facets: r.facets, appliedFilters: r.appliedFilters }, 'Search results', { pagination: r.pagination, meta: r.meta });
  },
  async suggest(req, res) {
    ok(res, await productSearchService.suggest(req.query.q, { userId: req.user?.id }));
  },
  async featured(req, res) { ok(res, await productService.listByFlag('featured', Number(req.query.limit) || 12)); },
  async trending(req, res) { ok(res, await productService.listByFlag('trending', Number(req.query.limit) || 12)); },
  async bestsellers(req, res) { ok(res, await productService.listByFlag('bestseller', Number(req.query.limit) || 12)); },
  async newArrivals(req, res) { ok(res, await productService.listByFlag('new', Number(req.query.limit) || 12)); },
  async recommendations(req, res) {
    const r = await recommendationService.forUser(req.user?.id, Number(req.query.limit) || 12);
    ok(res, r.products, 'Recommendations', { meta: { personalized: r.personalized, basis: r.basis } });
  },
  async bySlug(req, res) { ok(res, await productService.getBySlug(req.params.slug, { user: req.user })); },
  async byIds(req, res) {
    const ids = String(req.query.ids || '').split(',').slice(0, 50);
    ok(res, await productService.getByIds(ids));
  },
  async related(req, res) { ok(res, await recommendationService.related(req.params.id, Number(req.query.limit) || 12)); },
  async boughtTogether(req, res) {
    const r = await recommendationService.frequentlyBoughtTogether(req.params.id, 4);
    ok(res, r.products, 'Frequently bought together', { meta: { basis: r.basis } });
  },
  async reviews(req, res) {
    const r = await reviewService.listForProduct(req.params.id, req.query);
    ok(res, { items: r.items, summary: r.summary }, 'Reviews', { pagination: r.pagination });
  },
  async shippingEstimate(req, res) {
    const methods = shipping.listMethods().map((m) => ({ ...m, ...shipping.estimate(m.id, req.query.postalCode) }));
    ok(res, { postalCode: req.query.postalCode, serviceable: shipping.estimate('standard', req.query.postalCode).serviceable, methods });
  },
  async categoryTree(_req, res) { ok(res, await categoryService.getTree()); },
  async categoryBySlug(req, res) { ok(res, await categoryService.getBySlug(req.params.slug)); },
  async categoryFilters(req, res) { ok(res, await categoryService.getFilters(req.params.id)); },
  async brands(req, res) {
    const r = await brandService.list({ q: req.query.q, featured: req.query.featured === 'true', page: Number(req.query.page) || 1, limit: Math.min(200, Number(req.query.limit) || 100) });
    ok(res, r.items, 'Brands', { pagination: r.pagination });
  },
  async brandBySlug(req, res) { ok(res, await brandService.getBySlug(req.params.slug)); },
};
