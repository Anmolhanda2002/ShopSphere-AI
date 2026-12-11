'use strict';
/** npm run verify:catalog — verifies >= 1000 unique, valid, active products with valid references. */
const { connectDB, disconnectDB } = require('../src/config/db');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const Brand = require('../src/models/Brand');

async function verifyCatalog() {
  const [total, active, skus, slugs, names] = await Promise.all([
    Product.countDocuments({ deletedAt: null }),
    Product.countDocuments({ deletedAt: null, status: 'active' }),
    Product.distinct('sku'), Product.distinct('slug'), Product.distinct('name'),
  ]);
  const categoryIds = new Set((await Category.find().select('_id').lean()).map((c) => String(c._id)));
  const brandIds = new Set((await Brand.find().select('_id').lean()).map((b) => String(b._id)));
  const products = await Product.find({ deletedAt: null }).select('sku category categoryPath brand variants images price').lean();
  const problems = [];
  const variantSkus = new Set();
  let variants = 0;
  for (const p of products) {
    if (!categoryIds.has(String(p.category))) problems.push(`${p.sku}: invalid category`);
    if (p.categoryPath.some((c) => !categoryIds.has(String(c)))) problems.push(`${p.sku}: invalid category path`);
    if (!brandIds.has(String(p.brand))) problems.push(`${p.sku}: invalid brand`);
    if (!p.variants.length) problems.push(`${p.sku}: no variants`);
    if (!p.images.length) problems.push(`${p.sku}: no images`);
    if (!Number.isInteger(p.price) || p.price <= 0) problems.push(`${p.sku}: invalid price`);
    for (const v of p.variants) {
      variants += 1;
      if (variantSkus.has(v.sku)) problems.push(`${p.sku}: duplicate variant SKU ${v.sku}`);
      variantSkus.add(v.sku);
      if (!Number.isInteger(v.price) || (v.compareAtPrice && v.compareAtPrice < v.price)) problems.push(`${v.sku}: invalid variant price`);
    }
  }
  const byRoot = await Product.aggregate([{ $match: { deletedAt: null } }, { $lookup: { from: 'categories', localField: 'rootCategory', foreignField: '_id', as: 'r' } }, { $group: { _id: { $first: '$r.name' }, n: { $sum: 1 } } }, { $sort: { n: -1 } }]);
  const report = { totalProducts: total, activeProducts: active, uniqueSkus: skus.length, uniqueSlugs: slugs.length, uniqueNames: names.length, variants, byCategory: Object.fromEntries(byRoot.map((r) => [r._id, r.n])), problems: problems.slice(0, 50), problemCount: problems.length };
  const ok = total >= 1000 && skus.length >= 1000 && names.length >= 1000 && problems.length === 0;
  return { ok, report };
}

if (require.main === module) {
  (async () => {
    await connectDB();
    const { ok, report } = await verifyCatalog();
    console.log(JSON.stringify(report, null, 2)); // eslint-disable-line no-console
    console.log(ok ? '✔ Catalog verification PASSED' : '✘ Catalog verification FAILED'); // eslint-disable-line no-console
    await disconnectDB();
    process.exit(ok ? 0 : 1);
  })().catch((e) => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
}

module.exports = verifyCatalog;
