'use strict';
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Inventory = require('../models/Inventory');
const InventoryMovement = require('../models/InventoryMovement');
const { generateProducts } = require('./productGenerator');
const { invalidate } = require('../services/catalogVocabulary');
const categoryService = require('../services/categoryService');

/**
 * Upserts the generated catalog by SKU using bulkWrite (repeatable, no duplicates).
 * Existing products keep their live stock, ratings and sales; descriptive fields are refreshed.
 */
async function seedProducts() {
  const [cats, brands] = await Promise.all([Category.find().lean(), Brand.find().lean()]);
  const catBySlug = new Map(cats.map((c) => [c.slug, c]));
  const brandByName = new Map(brands.map((b) => [b.name, b]));
  const collections = {};
  for (const c of cats) if (c.gender && c.parent) { const root = cats.find((x) => String(x._id) === String(c.parent)); collections[root.slug] = { ...(collections[root.slug] || {}), [c.gender]: c._id }; }

  const generated = generateProducts();
  const existing = new Set((await Product.find({ sku: { $in: generated.map((g) => g.sku) } }).select('sku').lean()).map((p) => p.sku));
  const ops = [];
  const newOnes = [];
  for (const g of generated) {
    const sub = catBySlug.get(g.subcategorySlug);
    const root = catBySlug.get(g.rootSlug);
    const brand = brandByName.get(g.brandName);
    if (!sub || !root || !brand) throw new Error(`Missing reference for ${g.sku}: ${!sub ? g.subcategorySlug : !root ? g.rootSlug : g.brandName}`);
    const path = [root._id, sub._id];
    const coll = collections[g.rootSlug] || {};
    for (const gender of g.gender === 'unisex' ? ['men', 'women'] : [g.gender]) if (coll[gender]) path.push(coll[gender]);
    const doc = new Product({
      ...g, _discount: undefined, subcategorySlug: undefined, rootSlug: undefined,
      category: sub._id, subcategory: sub._id, rootCategory: root._id, categoryPath: path, brand: brand._id,
    });
    doc.recomputeDerived();
    const obj = doc.toObject();
    const { _id, createdAt, salesCount, viewCount, rating, variants, totalStock, inStock, isBestseller, isFeatured, ...descriptive } = obj;
    delete descriptive.updatedAt;
    if (existing.has(g.sku)) {
      // keep live inventory/sales; refresh descriptive & pricing fields only
      ops.push({ updateOne: { filter: { sku: g.sku }, update: { $set: { ...descriptive } } } });
    } else {
      ops.push({ insertOne: { document: { ...obj, createdAt, updatedAt: createdAt } } });
      newOnes.push(obj);
    }
  }
  const BATCH = 250;
  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < ops.length; i += BATCH) {
    // eslint-disable-next-line no-await-in-loop
    const r = await Product.bulkWrite(ops.slice(i, i + BATCH), { ordered: false });
    inserted += r.insertedCount; updated += r.modifiedCount;
  }
  // Inventory metadata + initial stock movements for newly created products.
  if (newOnes.length) {
    const invOps = [];
    const movements = [];
    for (const p of newOnes) {
      for (const v of p.variants) {
        invOps.push({ updateOne: { filter: { variantSku: v.sku, warehouse: 'MAIN-BLR' }, update: { $setOnInsert: { product: p._id, variantSku: v.sku, lowStockThreshold: 5, reorderQuantity: 40, supplier: { name: `${p.brandName} Distribution`, leadTimeDays: 7 } } }, upsert: true } });
        movements.push({ product: p._id, variantSku: v.sku, type: 'initial', quantity: v.stock, stockAfter: v.stock, reason: 'Seed catalog' });
      }
    }
    for (let i = 0; i < invOps.length; i += 1000) await Inventory.bulkWrite(invOps.slice(i, i + 1000), { ordered: false }); // eslint-disable-line no-await-in-loop
    for (let i = 0; i < movements.length; i += 2000) await InventoryMovement.insertMany(movements.slice(i, i + 2000), { ordered: false }); // eslint-disable-line no-await-in-loop
  }
  await Product.syncIndexes();
  await Brand.bulkWrite((await Product.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: '$brand', n: { $sum: 1 } } }])).map((b) => ({ updateOne: { filter: { _id: b._id }, update: { productCount: b.n } } })));
  await categoryService.refreshCounts();
  invalidate();
  const total = await Product.countDocuments({ deletedAt: null });
  return { generated: generated.length, inserted, updated, totalProducts: total };
}

module.exports = seedProducts;
require('./seedUtils').cli('products', seedProducts, module);
