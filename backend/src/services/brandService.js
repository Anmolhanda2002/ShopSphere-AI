'use strict';
const Brand = require('../models/Brand');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const cache = require('./cacheService');
const vocabulary = require('./catalogVocabulary');
const { slugify, escapeRegex } = require('../utils/text');
const { buildPagination } = require('../utils/pagination');

async function list({ q, featured, includeInactive = false, page = 1, limit = 100 } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  if (featured) filter.isFeatured = true;
  if (q) filter.name = new RegExp(escapeRegex(q), 'i');
  const [items, total] = await Promise.all([
    Brand.find(filter).sort({ isFeatured: -1, name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Brand.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function getBySlug(slug) {
  const brand = await Brand.findOne({ slug, isActive: true }).lean();
  if (!brand) throw ApiError.notFound('Brand not found');
  return brand;
}

async function invalidate() { vocabulary.invalidate(); await cache.delPrefix('facets:'); await cache.delPrefix('home:'); }

async function create(data) {
  const slug = slugify(data.slug || data.name);
  if (await Brand.exists({ slug })) throw ApiError.conflict('Brand already exists');
  const brand = await Brand.create({ ...data, slug });
  await invalidate();
  return brand;
}

async function update(id, data) {
  const brand = await Brand.findById(id);
  if (!brand) throw ApiError.notFound('Brand not found');
  if (data.slug) data.slug = slugify(data.slug);
  const renamed = data.name && data.name !== brand.name;
  Object.assign(brand, data);
  await brand.save();
  if (renamed) await Product.updateMany({ brand: brand._id }, { brandName: brand.name });
  await invalidate();
  return brand;
}

async function remove(id) {
  const n = await Product.countDocuments({ brand: id, deletedAt: null });
  if (n) throw ApiError.conflict(`Brand has ${n} products. Deactivate it instead.`);
  await Brand.deleteOne({ _id: id });
  await invalidate();
}

module.exports = { list, getBySlug, create, update, remove };
