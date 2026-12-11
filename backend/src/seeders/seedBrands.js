'use strict';
const fs = require('fs');
const path = require('path');
const Brand = require('../models/Brand');
const { BRANDS } = require('./data/catalogData');
const { slugify } = require('../utils/text');
const { invalidate } = require('../services/catalogVocabulary');

const DIR = path.resolve(__dirname, '../../public/brands');
const PALETTE = ['#0f172a', '#1d4ed8', '#b91c1c', '#15803d', '#7e22ce', '#c2410c', '#0f766e', '#be185d'];

function logoSvg(name, color) {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase().replace(/[<&>]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><rect width="200" height="200" rx="40" fill="${color}"/><text x="100" y="122" text-anchor="middle" font-family="Georgia, serif" font-size="72" font-weight="700" fill="#fff">${initials}</text></svg>`;
}

/** Upserts brands by slug with generated monogram logos. */
async function seedBrands() {
  fs.mkdirSync(DIR, { recursive: true });
  const ops = BRANDS.map(([name, description, segment], i) => {
    const slug = slugify(name);
    fs.writeFileSync(path.join(DIR, `${slug}.svg`), logoSvg(name, PALETTE[i % PALETTE.length]));
    return {
      updateOne: {
        filter: { slug },
        update: {
          $set: { name, description, logo: `/static/brands/${slug}.svg`, seller: { name: `${name} Retail Pvt. Ltd.`, rating: 4 + ((i * 7) % 10) / 10, location: ['Bengaluru', 'Mumbai', 'Delhi', 'Chennai', 'Pune'][i % 5] } },
          $setOnInsert: { isActive: true, isFeatured: ['fashion', 'sport', 'electronics'].includes(segment) && i % 2 === 0 },
        },
        upsert: true,
      },
    };
  });
  const r = await Brand.bulkWrite(ops);
  invalidate();
  return { brands: BRANDS.length, inserted: r.upsertedCount };
}

module.exports = seedBrands;
require('./seedUtils').cli('brands', seedBrands, module);
