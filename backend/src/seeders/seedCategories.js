'use strict';
const fs = require('fs');
const path = require('path');
const Category = require('../models/Category');
const { CATEGORY_TREE, TEMPLATES } = require('./data/catalogData');
const { productSvg } = require('./svgArt');
const { invalidate } = require('../services/catalogVocabulary');

const CAT_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#7c3aed', '#d97706', '#0d9488', '#db2777', '#4f46e5', '#0891b2'];
const DIR = path.resolve(__dirname, '../../public/categories');

/** Upserts the category hierarchy by slug (repeatable; never deletes admin-created categories). */
async function seedCategories() {
  fs.mkdirSync(DIR, { recursive: true });
  let n = 0;
  for (const [ri, root] of CATEGORY_TREE.entries()) {
    const rootShape = TEMPLATES.find((t) => t.root === root.slug)?.shape || 'box';
    fs.writeFileSync(path.join(DIR, `${root.slug}.svg`), productSvg(rootShape, CAT_COLORS[ri % CAT_COLORS.length]));
    // eslint-disable-next-line no-await-in-loop
    const r = await Category.findOneAndUpdate(
      { slug: root.slug },
      { $set: { name: root.name, description: root.description, taxRateBp: root.taxRateBp, filters: root.filters, synonyms: root.synonyms || [], image: `/static/categories/${root.slug}.svg`, seo: { title: `${root.name} — Shop online at ShopSphere`, description: root.description } }, $setOnInsert: { parent: null, ancestors: [], level: 0, sortOrder: ri, isActive: true, isFeatured: true } },
      { upsert: true, returnDocument: 'after' },
    );
    n += 1;
    for (const [ci, child] of root.children.entries()) {
      const shape = TEMPLATES.find((t) => t.sub === child.slug)?.shape || rootShape;
      fs.writeFileSync(path.join(DIR, `${child.slug}.svg`), productSvg(shape, CAT_COLORS[(ri + ci) % CAT_COLORS.length]));
      const set = { name: child.name, taxRateBp: child.taxRateBp ?? root.taxRateBp, synonyms: child.synonyms || [], image: `/static/categories/${child.slug}.svg`, gender: child.gender || null, description: `${child.name} in ${root.name}.`, seo: { title: `${child.name} — Buy online at ShopSphere`, description: `Shop ${child.name.toLowerCase()} at the best prices with fast delivery.` } };
      if (child.filters) set.filters = child.filters;
      // eslint-disable-next-line no-await-in-loop
      await Category.updateOne({ slug: child.slug }, { $set: set, $setOnInsert: { parent: r._id, ancestors: [r._id], level: 1, sortOrder: ci, isActive: true, isFeatured: ['t-shirts', 'sneakers', 'smartphones', 'kurtas', 'headphones', 'watches', 'skincare', 'running-shoes', 'home-decor', 'laptops'].includes(child.slug) } }, { upsert: true });
      n += 1;
    }
  }
  invalidate();
  return { categories: n };
}

module.exports = seedCategories;
require('./seedUtils').cli('categories', seedCategories, module);
