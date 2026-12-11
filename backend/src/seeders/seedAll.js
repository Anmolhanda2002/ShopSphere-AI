'use strict';
/**
 * Full, repeatable seed:  npm run seed
 * Destructive reset (non-production only, explicit confirmation):  npm run seed:reset -- --yes
 */
const { connectDB, disconnectDB } = require('../config/db');
const { assertResetAllowed, resetCollections } = require('./seedUtils');
const seedAdmin = require('./seedAdmin');
const seedUsers = require('./seedUsers');
const seedCategories = require('./seedCategories');
const seedBrands = require('./seedBrands');
const seedProducts = require('./seedProducts');
const seedCoupons = require('./seedCoupons');
const seedContent = require('./seedContent');
const seedOrders = require('./seedOrders');
const seedReviews = require('./seedReviews');
const Product = require('../models/Product');
const ingestion = require('../ai/rag/ingestionService');
const { allIdle } = require('../queues/queueFactory');

async function seedAll({ reset = false, log = console.log } = {}) { // eslint-disable-line no-console
  if (reset) log('[seed] reset: deleted collections', await resetCollections());
  const steps = [
    ['admin & roles', seedAdmin], ['customers', seedUsers], ['categories', seedCategories], ['brands', seedBrands],
    ['products', seedProducts], ['coupons', seedCoupons], ['content', seedContent], ['orders', seedOrders], ['reviews', seedReviews],
  ];
  const results = {};
  for (const [name, fn] of steps) {
    const t = Date.now();
    // eslint-disable-next-line no-await-in-loop
    results[name] = await fn();
    log(`[seed] ${name}: ${JSON.stringify(results[name])} (${Date.now() - t}ms)`);
  }
  results.knowledge = await ingestion.syncBuiltInSources();
  await allIdle();
  log(`[seed] knowledge base: ${JSON.stringify(results.knowledge)}`);

  const [total, distinctSkus, distinctNames] = await Promise.all([
    Product.countDocuments({ deletedAt: null }),
    Product.distinct('sku').then((x) => x.length),
    Product.distinct('name').then((x) => x.length),
  ]);
  log(`[seed] TOTAL PRODUCTS: ${total} (distinct SKUs ${distinctSkus}, distinct names ${distinctNames})`);
  if (total < 1000 || distinctSkus < 1000 || distinctNames < 1000) throw new Error(`Catalog verification failed: expected >= 1000 unique products, found ${total}`);
  return { ...results, totalProducts: total };
}

if (require.main === module) {
  (async () => {
    try {
      const reset = assertResetAllowed();
      await connectDB();
      await seedAll({ reset });
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      console.error('[seed] failed:', err.message); // eslint-disable-line no-console
      await disconnectDB().catch(() => {});
      process.exit(1);
    }
  })();
}

module.exports = seedAll;
