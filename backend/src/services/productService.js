'use strict';
const mongoose = require('mongoose');
const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Review = require('../models/Review');
const RecentlyViewed = require('../models/RecentlyViewed');
const InventoryMovement = require('../models/InventoryMovement');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const cache = require('./cacheService');
const { bus, EVENTS } = require('../events/eventBus');
const { slugify, escapeRegex } = require('../utils/text');
const { buildPagination } = require('../utils/pagination');
const { getVocabulary, rootOf } = require('./catalogVocabulary');
const { LIST_PROJECTION } = require('./productSearchService');

const PUBLIC = { status: 'active', deletedAt: null };

/**
 * categoryPath = ancestors + category + matching gender collection (e.g. a men's shirt is reachable
 * under fashion > shirts AND fashion > men's clothing). Unisex products join both men & women.
 */
async function buildCategoryPath(categoryId, gender) {
  const category = await Category.findById(categoryId).lean();
  if (!category) throw ApiError.badRequest('Category not found');
  const path = [...category.ancestors, category._id];
  const vocab = await getVocabulary();
  const rootSlug = rootOf(vocab, category.slug);
  const collections = vocab.genderCollections[rootSlug] || {};
  const targets = gender === 'unisex' ? ['men', 'women'] : [gender];
  for (const g of targets) {
    const slug = collections[g];
    if (slug) { const c = vocab.bySlug.get(slug); if (c && !path.map(String).includes(String(c._id))) path.push(c._id); }
  }
  return { categoryPath: path, rootCategory: category.ancestors[0] || category._id, category };
}

async function uniqueSlug(base, excludeId) {
  let slug = slugify(base);
  let i = 1;
  // eslint-disable-next-line no-await-in-loop
  while (await Product.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })) { i += 1; slug = `${slugify(base)}-${i}`; }
  return slug;
}

async function assertSkusFree(product, excludeId) {
  const skus = [product.sku, ...(product.variants || []).map((v) => v.sku)].map((s) => String(s).toUpperCase());
  if (new Set(skus.slice(1)).size !== skus.length - 1) throw ApiError.badRequest('Variant SKUs must be unique within the product');
  const clash = await Product.findOne({ _id: { $ne: excludeId }, $or: [{ sku: { $in: skus } }, { 'variants.sku': { $in: skus } }] }).select('sku').lean();
  if (clash) throw ApiError.conflict(`SKU already used by product ${clash.sku}`);
}

async function invalidateCaches() {
  await Promise.all([cache.delPrefix('facets:'), cache.delPrefix('home:'), cache.delPrefix('products:')]);
}

// ---------- public ----------

async function getBySlug(slug, { user } = {}) {
  const product = await Product.findOne({ slug, ...PUBLIC })
    .populate('category', 'name slug filters')
    .populate('brand', 'name slug logo description seller')
    .lean();
  if (!product) throw ApiError.notFound('Product not found');
  const crumbs = await Category.find({ _id: { $in: product.categoryPath } }).select('name slug level gender').lean();
  product.breadcrumbs = crumbs.filter((c) => !c.gender).sort((a, b) => a.level - b.level);
  Product.updateOne({ _id: product._id }, { $inc: { viewCount: 1 } }).exec().catch(() => {});
  if (user) {
    const u = await User.findById(user.id).select('preferences').lean();
    if (u?.preferences?.personalization !== false) {
      RecentlyViewed.updateOne({ user: user.id, product: product._id }, { viewedAt: new Date() }, { upsert: true }).exec().catch(() => {});
    }
  }
  return product;
}

async function getByIds(ids) {
  const valid = ids.filter((id) => mongoose.isValidObjectId(id));
  const products = await Product.find({ _id: { $in: valid }, ...PUBLIC }).select(LIST_PROJECTION).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  return valid.map((id) => byId.get(String(id))).filter(Boolean);
}

async function listByFlag(flag, limit = 12) {
  return cache.wrap(`home:${flag}:${limit}`, 120, async () => {
    const q = { ...PUBLIC };
    let sort = { salesCount: -1 };
    if (flag === 'featured') q.isFeatured = true;
    if (flag === 'bestseller') { q.isBestseller = true; sort = { salesCount: -1 }; }
    if (flag === 'new') { sort = { createdAt: -1 }; }
    if (flag === 'deals') { q.discountPercent = { $gte: 30 }; sort = { discountPercent: -1 }; }
    if (flag === 'trending') sort = { viewCount: -1, salesCount: -1 };
    return Product.find(q).select(LIST_PROJECTION).sort(sort).limit(limit).lean();
  });
}

async function getRecentlyViewed(userId, limit = 12) {
  const rows = await RecentlyViewed.find({ user: userId }).sort({ viewedAt: -1 }).limit(limit).lean();
  return getByIds(rows.map((r) => r.product));
}

async function clearRecentlyViewed(userId) {
  await RecentlyViewed.deleteMany({ user: userId });
}

// ---------- admin ----------

async function adminList(query) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Number(query.limit) || 25);
  const filter = {};
  if (query.deleted === 'true') filter.deletedAt = { $ne: null }; else filter.deletedAt = null;
  if (query.status) filter.status = query.status;
  if (query.q) {
    const re = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: re }, { sku: re }, { 'variants.sku': re }, { brandName: re }];
  }
  if (query.category && mongoose.isValidObjectId(query.category)) filter.categoryPath = query.category;
  if (query.brand && mongoose.isValidObjectId(query.brand)) filter.brand = query.brand;
  if (query.stock === 'out') filter.totalStock = 0;
  if (query.stock === 'low') filter.totalStock = { $gt: 0, $lte: 10 };
  if (query.featured === 'true') filter.isFeatured = true;
  const sortMap = { newest: { createdAt: -1 }, name: { name: 1 }, price_asc: { price: 1 }, price_desc: { price: -1 }, stock: { totalStock: 1 }, sales: { salesCount: -1 } };
  const [items, total] = await Promise.all([
    Product.find(filter).select('name slug sku brandName category price compareAtPrice discountPercent totalStock status isFeatured isBestseller images rating salesCount createdAt deletedAt publishAt variants.sku variants.stock')
      .populate('category', 'name slug').sort(sortMap[query.sort] || sortMap.newest).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function adminGet(id) {
  const p = await Product.findById(id).populate('category', 'name slug').populate('brand', 'name slug').lean();
  if (!p) throw ApiError.notFound('Product not found');
  return p;
}

async function create(data, actor) {
  const brand = await Brand.findById(data.brand).lean();
  if (!brand) throw ApiError.badRequest('Brand not found');
  const { categoryPath, rootCategory, category } = await buildCategoryPath(data.category, data.gender);
  await assertSkusFree(data);
  const product = new Product({
    ...data,
    slug: await uniqueSlug(data.slug || data.name),
    brandName: brand.name,
    categoryPath,
    rootCategory,
    subcategory: category.level > 0 ? category._id : undefined,
    status: data.publishAt && new Date(data.publishAt) > new Date() ? 'scheduled' : (data.status || 'active'),
    createdBy: actor?._id,
    updatedBy: actor?._id,
  });
  await product.save();
  if (product.variants.length) {
    await InventoryMovement.insertMany(product.variants.map((v) => ({ product: product._id, variantSku: v.sku, type: 'initial', quantity: v.stock, stockAfter: v.stock, actor: actor?._id, reason: 'Product created' })));
  }
  await invalidateCaches();
  return product;
}

async function update(id, data, actor) {
  const product = await Product.findById(id);
  if (!product) throw ApiError.notFound('Product not found');
  const before = { price: product.price, variants: new Map(product.variants.map((v) => [v.sku, v.stock])), totalStock: product.totalStock };
  if (data.brand && String(data.brand) !== String(product.brand)) {
    const brand = await Brand.findById(data.brand).lean();
    if (!brand) throw ApiError.badRequest('Brand not found');
    product.brandName = brand.name;
  }
  if (data.category || data.gender !== undefined) {
    const { categoryPath, rootCategory, category } = await buildCategoryPath(data.category || product.category, data.gender ?? product.gender);
    Object.assign(product, { categoryPath, rootCategory, subcategory: category.level > 0 ? category._id : undefined });
  }
  if (data.variants || data.sku) await assertSkusFree({ sku: data.sku || product.sku, variants: data.variants || product.variants }, product._id);
  if (data.slug) data.slug = await uniqueSlug(data.slug, product._id);
  if (data.publishAt && new Date(data.publishAt) > new Date()) data.status = 'scheduled';
  Object.assign(product, data, { updatedBy: actor?._id });
  await product.save();

  // Stock deltas made through the product editor are recorded as adjustments.
  const movements = [];
  for (const v of product.variants) {
    const prev = before.variants.get(v.sku) ?? 0;
    if (prev !== v.stock) movements.push({ product: product._id, variantSku: v.sku, type: 'adjustment', quantity: v.stock - prev, stockAfter: v.stock, actor: actor?._id, reason: 'Edited in product form' });
  }
  if (movements.length) await InventoryMovement.insertMany(movements);
  if (product.price < before.price) bus.emitSafe(EVENTS.PRICE_CHANGED, { productId: product._id, oldPrice: before.price, newPrice: product.price });
  if (before.totalStock === 0 && product.totalStock > 0) bus.emitSafe(EVENTS.STOCK_CHANGED, { productId: product._id, backInStock: true });
  await invalidateCaches();
  return product;
}

async function softDelete(id, actor) {
  const p = await Product.findOneAndUpdate({ _id: id, deletedAt: null }, { deletedAt: new Date(), status: 'inactive', updatedBy: actor?._id }, { returnDocument: 'after' });
  if (!p) throw ApiError.notFound('Product not found');
  await invalidateCaches();
  return p;
}

async function restore(id, actor) {
  const p = await Product.findOneAndUpdate({ _id: id, deletedAt: { $ne: null } }, { deletedAt: null, status: 'inactive', updatedBy: actor?._id }, { returnDocument: 'after' });
  if (!p) throw ApiError.notFound('Deleted product not found');
  await invalidateCaches();
  return p;
}

async function hardDelete(id) {
  const p = await Product.findById(id);
  if (!p) throw ApiError.notFound('Product not found');
  if (!p.deletedAt) throw ApiError.badRequest('Soft-delete the product before deleting it permanently');
  const Order = mongoose.model('Order');
  if (await Order.exists({ 'items.product': p._id })) throw ApiError.conflict('Product appears in orders and cannot be permanently deleted');
  await Promise.all([p.deleteOne(), Review.deleteMany({ product: p._id })]);
  await invalidateCaches();
}

async function duplicate(id, actor) {
  const src = await Product.findById(id).lean();
  if (!src) throw ApiError.notFound('Product not found');
  const suffix = Date.now().toString(36).toUpperCase().slice(-5);
  const copy = new Product({
    ...src,
    _id: undefined,
    name: `${src.name} (Copy)`,
    slug: await uniqueSlug(`${src.name}-copy`),
    sku: `${src.sku}-C${suffix}`,
    variants: src.variants.map((v) => ({ ...v, _id: undefined, sku: `${v.sku}-C${suffix}`, stock: 0 })),
    status: 'draft',
    isFeatured: false,
    isBestseller: false,
    rating: { average: 0, count: 0 },
    salesCount: 0,
    viewCount: 0,
    createdBy: actor?._id,
    createdAt: undefined,
    updatedAt: undefined,
  });
  await copy.save();
  return copy;
}

const CSV_COLUMNS = ['name', 'sku', 'brand', 'category', 'gender', 'shortDescription', 'description', 'price', 'compareAtPrice', 'stock', 'sizes', 'colors', 'images', 'tags', 'attributes', 'status', 'isFeatured', 'isBestseller'];

/**
 * CSV import: validates each row and returns row-level errors; valid rows are upserted by SKU.
 * Prices are in rupees in the CSV; sizes/colors/images/tags are pipe-separated; attributes are "key:value;key:value".
 */
async function importCsv(buffer, actor) {
  let rows;
  try {
    rows = parse(buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true, relax_column_count: true });
  } catch (e) {
    throw ApiError.badRequest(`Could not parse CSV: ${e.message}`);
  }
  if (rows.length > 2000) throw ApiError.badRequest('Maximum 2000 rows per import');
  const [categories, brands] = await Promise.all([Category.find().select('slug').lean(), Brand.find().select('slug name').lean()]);
  const catBySlug = new Map(categories.map((c) => [c.slug, c]));
  const brandBySlug = new Map(brands.flatMap((b) => [[b.slug, b], [b.name.toLowerCase(), b]]));
  const errors = [];
  const ops = [];
  const seenSkus = new Set();
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNo = i + 2; // header is row 1
    const rowErrors = [];
    const sku = String(r.sku || '').toUpperCase().trim();
    if (!r.name) rowErrors.push('name is required');
    if (!/^[A-Z0-9-]{3,40}$/.test(sku)) rowErrors.push('sku must be 3-40 chars of A-Z, 0-9 or -');
    if (seenSkus.has(sku)) rowErrors.push('duplicate sku in file');
    const brand = brandBySlug.get(String(r.brand || '').toLowerCase());
    if (!brand) rowErrors.push(`unknown brand "${r.brand}"`);
    const cat = catBySlug.get(String(r.category || '').toLowerCase());
    if (!cat) rowErrors.push(`unknown category "${r.category}"`);
    const price = Number(r.price);
    const compareAt = r.compareAtPrice ? Number(r.compareAtPrice) : price;
    const stock = Number(r.stock ?? 0);
    if (!Number.isFinite(price) || price <= 0) rowErrors.push('price must be a positive number');
    if (!Number.isFinite(compareAt) || compareAt < price) rowErrors.push('compareAtPrice must be >= price');
    if (!Number.isInteger(stock) || stock < 0) rowErrors.push('stock must be a non-negative integer');
    if (r.gender && !['men', 'women', 'kids', 'unisex'].includes(r.gender)) rowErrors.push('gender must be men|women|kids|unisex');
    const images = String(r.images || '').split('|').map((s) => s.trim()).filter(Boolean);
    if (images.some((u) => !/^https:\/\/[^\s]+$/.test(u))) rowErrors.push('images must be https URLs');
    const attributes = {};
    for (const pair of String(r.attributes || '').split(';').filter(Boolean)) {
      const [k, ...v] = pair.split(':');
      if (!k || !v.length || !/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(k.trim())) { rowErrors.push(`invalid attribute "${pair}"`); continue; }
      attributes[k.trim()] = v.join(':').trim();
    }
    if (rowErrors.length) { errors.push({ row: rowNo, sku, errors: rowErrors }); continue; }
    seenSkus.add(sku);
    const sizes = String(r.sizes || '').split('|').map((s) => s.trim()).filter(Boolean);
    const colors = String(r.colors || '').split('|').map((s) => s.trim()).filter(Boolean);
    const combos = [];
    for (const c of colors.length ? colors : [null]) for (const s of sizes.length ? sizes : [null]) combos.push({ color: c, size: s });
    const variants = combos.map(({ color, size }) => ({
      sku: [sku, color && color.slice(0, 3).toUpperCase(), size && size.toUpperCase()].filter(Boolean).join('-').replace(/[^A-Z0-9-]/g, ''),
      color: color || undefined, size: size || undefined, price: Math.round(price * 100), compareAtPrice: Math.round(compareAt * 100), stock,
    }));
    // eslint-disable-next-line no-await-in-loop
    const { categoryPath, rootCategory, category } = await buildCategoryPath(cat._id, r.gender || null);
    const doc = new Product({
      name: r.name, sku, slug: slugify(`${r.name}-${sku}`), brand: brand._id, brandName: brand.name, category: cat._id,
      subcategory: category.level > 0 ? cat._id : undefined, categoryPath, rootCategory, gender: r.gender || null,
      shortDescription: r.shortDescription, description: r.description, images: images.map((url) => ({ url, alt: r.name })),
      tags: String(r.tags || '').split('|').map((s) => s.trim()).filter(Boolean), attributes, variants,
      status: ['draft', 'active', 'inactive'].includes(r.status) ? r.status : 'active',
      isFeatured: r.isFeatured === 'true', isBestseller: r.isBestseller === 'true', createdBy: actor?._id, updatedBy: actor?._id,
    });
    // eslint-disable-next-line no-await-in-loop
    const validationError = await doc.validate().then(() => null).catch((e) => e);
    if (validationError) { errors.push({ row: rowNo, sku, errors: Object.values(validationError.errors || {}).map((e) => e.message) }); continue; }
    const obj = doc.toObject();
    delete obj._id; delete obj.createdAt; delete obj.updatedAt; delete obj.rating; delete obj.salesCount; delete obj.viewCount;
    ops.push({ updateOne: { filter: { sku }, update: { $set: obj, $setOnInsert: { rating: { average: 0, count: 0 }, salesCount: 0, viewCount: 0 } }, upsert: true } });
  }
  // A variant SKU clashing with another product is reported, not silently overwritten.
  const variantSkus = ops.flatMap((o) => o.updateOne.update.$set.variants.map((v) => v.sku));
  const clashes = await Product.find({ 'variants.sku': { $in: variantSkus } }).select('sku variants.sku').lean();
  const clashSet = new Set();
  for (const c of clashes) for (const v of c.variants) if (variantSkus.includes(v.sku)) clashSet.add(`${v.sku}|${c.sku}`);
  const finalOps = ops.filter((o) => {
    const own = o.updateOne.filter.sku;
    const bad = o.updateOne.update.$set.variants.find((v) => [...clashSet].some((x) => x.startsWith(`${v.sku}|`) && !x.endsWith(`|${own}`)));
    if (bad) errors.push({ row: null, sku: own, errors: [`variant SKU ${bad.sku} belongs to another product`] });
    return !bad;
  });
  let result = { upsertedCount: 0, modifiedCount: 0 };
  if (finalOps.length) result = await Product.bulkWrite(finalOps, { ordered: false });
  await invalidateCaches();
  return { totalRows: rows.length, created: result.upsertedCount, updated: result.modifiedCount, failed: errors.length, errors };
}

async function exportCsv(query = {}) {
  const filter = { deletedAt: null };
  if (query.status) filter.status = query.status;
  const products = await Product.find(filter).populate('category', 'slug').populate('brand', 'slug').lean();
  const rows = products.map((p) => ({
    name: p.name,
    sku: p.sku,
    brand: p.brand?.slug,
    category: p.category?.slug,
    gender: p.gender || '',
    shortDescription: p.shortDescription || '',
    description: p.description || '',
    price: (p.price / 100).toFixed(2),
    compareAtPrice: ((p.compareAtPrice || p.price) / 100).toFixed(2),
    stock: p.totalStock,
    sizes: (p.sizes || []).join('|'),
    colors: (p.colors || []).join('|'),
    images: (p.images || []).map((i) => i.url).join('|'),
    tags: (p.tags || []).join('|'),
    attributes: (p.attrs || []).map((a) => `${a.k}:${a.v}`).join(';'),
    status: p.status,
    isFeatured: String(Boolean(p.isFeatured)),
    isBestseller: String(Boolean(p.isBestseller)),
  }));
  // Guard against CSV formula injection when opened in spreadsheet software.
  const safe = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v])));
  return stringify(safe, { header: true, columns: CSV_COLUMNS });
}

/** Publishes scheduled products whose publishAt has passed (called by the scheduler job). */
async function publishScheduled() {
  const res = await Product.updateMany({ status: 'scheduled', publishAt: { $lte: new Date() }, deletedAt: null }, { status: 'active' });
  if (res.modifiedCount) await invalidateCaches();
  return res.modifiedCount;
}

module.exports = {
  getBySlug, getByIds, listByFlag, getRecentlyViewed, clearRecentlyViewed, adminList, adminGet, create, update, softDelete, restore,
  hardDelete, duplicate, importCsv, exportCsv, publishScheduled, buildCategoryPath, invalidateCaches, CSV_COLUMNS,
};
