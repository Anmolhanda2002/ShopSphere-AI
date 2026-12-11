'use strict';
const Category = require('../models/Category');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const cache = require('./cacheService');
const vocabulary = require('./catalogVocabulary');
const { slugify } = require('../utils/text');

function buildTree(categories) {
  const byParent = new Map();
  for (const c of categories) {
    const key = c.parent ? String(c.parent) : 'root';
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(c);
  }
  const attach = (node) => ({ ...node, children: (byParent.get(String(node._id)) || []).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)).map(attach) });
  return (byParent.get('root') || []).sort((a, b) => a.sortOrder - b.sortOrder).map(attach);
}

async function getTree({ includeInactive = false } = {}) {
  const key = `categories:tree:${includeInactive}`;
  return cache.wrap(key, 300, async () => {
    const q = includeInactive ? {} : { isActive: true };
    const cats = await Category.find(q).select('-__v').lean();
    return buildTree(cats);
  });
}

async function getBySlug(slug) {
  const category = await Category.findOne({ slug, isActive: true }).lean();
  if (!category) throw ApiError.notFound('Category not found');
  const [children, ancestors] = await Promise.all([
    Category.find({ parent: category._id, isActive: true }).sort({ sortOrder: 1 }).lean(),
    Category.find({ _id: { $in: category.ancestors } }).select('name slug level').lean(),
  ]);
  ancestors.sort((a, b) => a.level - b.level);
  return { ...category, children, breadcrumbs: [...ancestors, { _id: category._id, name: category.name, slug: category.slug }] };
}

/** Filter definitions (inherited from ancestors when the category has none). */
async function getFilters(idOrSlug) {
  const q = /^[a-f0-9]{24}$/i.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  const category = await Category.findOne(q).lean();
  if (!category) throw ApiError.notFound('Category not found');
  const vocab = await vocabulary.getVocabulary();
  const { filterDefsFor, search } = require('./productSearchService');
  const defs = filterDefsFor(vocab, [category.slug]);
  const result = await search({ category: category.slug }, { page: 1, limit: 1, includeFacets: true, log: false });
  return { category: { _id: category._id, name: category.name, slug: category.slug }, filters: defs, facets: result.facets };
}

async function invalidate() {
  await cache.delPrefix('categories:');
  await cache.delPrefix('facets:');
  vocabulary.invalidate();
}

async function computeAncestors(parentId) {
  if (!parentId) return { ancestors: [], level: 0 };
  const parent = await Category.findById(parentId).lean();
  if (!parent) throw ApiError.badRequest('Parent category not found');
  return { ancestors: [...parent.ancestors, parent._id], level: parent.level + 1 };
}

async function create(data) {
  const slug = data.slug ? slugify(data.slug) : slugify(data.name);
  if (await Category.exists({ slug })) throw ApiError.conflict('A category with this slug already exists');
  const { ancestors, level } = await computeAncestors(data.parent);
  const sortOrder = data.sortOrder ?? (await Category.countDocuments({ parent: data.parent || null }));
  const cat = await Category.create({ ...data, slug, ancestors, level, sortOrder, parent: data.parent || null });
  await invalidate();
  return cat;
}

async function update(id, data) {
  const cat = await Category.findById(id);
  if (!cat) throw ApiError.notFound('Category not found');
  if (data.slug) data.slug = slugify(data.slug);
  const parentChanged = data.parent !== undefined && String(data.parent || '') !== String(cat.parent || '');
  if (parentChanged) {
    if (data.parent && (String(data.parent) === String(cat._id))) throw ApiError.badRequest('A category cannot be its own parent');
    if (data.parent) {
      const newParent = await Category.findById(data.parent).lean();
      if (!newParent) throw ApiError.badRequest('Parent category not found');
      if (newParent.ancestors.map(String).includes(String(cat._id))) throw ApiError.badRequest('Cannot move a category under its own descendant');
    }
  }
  Object.assign(cat, data, { parent: data.parent === undefined ? cat.parent : (data.parent || null) });
  if (parentChanged) {
    const { ancestors, level } = await computeAncestors(cat.parent);
    const oldPath = [...cat.ancestors.map(String), String(cat._id)];
    cat.ancestors = ancestors; cat.level = level;
    await cat.save();
    // Re-root descendants and re-link product category paths.
    const descendants = await Category.find({ ancestors: cat._id });
    for (const d of descendants) {
      const idx = d.ancestors.map(String).indexOf(String(cat._id));
      d.ancestors = [...ancestors, cat._id, ...d.ancestors.slice(idx + 1)];
      d.level = d.ancestors.length;
      // eslint-disable-next-line no-await-in-loop
      await d.save();
    }
    const affectedCats = [cat, ...descendants];
    for (const ac of affectedCats) {
      // eslint-disable-next-line no-await-in-loop
      const products = await Product.find({ category: ac._id }).select('categoryPath');
      for (const p of products) {
        const extra = p.categoryPath.map(String).filter((x) => !oldPath.includes(x) && x !== String(ac._id) && !ac.ancestors.map(String).includes(x));
        p.categoryPath = [...ac.ancestors, ac._id, ...extra];
        p.rootCategory = ac.ancestors[0] || ac._id;
        // eslint-disable-next-line no-await-in-loop
        await Product.updateOne({ _id: p._id }, { categoryPath: p.categoryPath, rootCategory: p.rootCategory });
      }
    }
  } else {
    await cat.save();
  }
  await invalidate();
  return cat;
}

async function remove(id) {
  const cat = await Category.findById(id);
  if (!cat) throw ApiError.notFound('Category not found');
  const [children, products] = await Promise.all([Category.countDocuments({ parent: id }), Product.countDocuments({ categoryPath: id, deletedAt: null })]);
  if (children) throw ApiError.conflict('Delete or move subcategories first');
  if (products) throw ApiError.conflict(`Category has ${products} products. Move them or deactivate the category instead.`);
  await cat.deleteOne();
  await invalidate();
}

async function reorder(items) {
  await Category.bulkWrite(items.map(({ id, sortOrder }) => ({ updateOne: { filter: { _id: id }, update: { sortOrder } } })));
  await invalidate();
}

async function refreshCounts() {
  const counts = await Product.aggregate([{ $match: { status: 'active', deletedAt: null } }, { $unwind: '$categoryPath' }, { $group: { _id: '$categoryPath', n: { $sum: 1 } } }]);
  await Category.updateMany({}, { productCount: 0 });
  if (counts.length) await Category.bulkWrite(counts.map((c) => ({ updateOne: { filter: { _id: c._id }, update: { productCount: c.n } } })));
  await invalidate();
}

module.exports = { getTree, getBySlug, getFilters, create, update, remove, reorder, refreshCounts, invalidate, buildTree };
