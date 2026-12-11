'use strict';
/**
 * npm run validate:images — validates every product/variant/category/brand/banner image URL.
 * Local paths (/static/..., /uploads/...) must exist on disk and be valid SVG/raster files;
 * external URLs must be https and answer HEAD/GET with 200 and an image content type.
 * Use --fix to replace broken image references with the documented local fallback image.
 */
const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../src/config/db');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const Brand = require('../src/models/Brand');
const Banner = require('../src/models/Banner');
const { productSvg } = require('../src/seeders/svgArt');

const PUBLIC = path.resolve(__dirname, '../public');
const UPLOADS = path.resolve(__dirname, '../uploads');
const FALLBACK = '/static/products/fallback.svg';

function checkLocal(url) {
  const rel = url.startsWith('/static/') ? path.join(PUBLIC, url.slice(8)) : path.join(UPLOADS, url.slice(9));
  if (!rel.startsWith(PUBLIC) && !rel.startsWith(UPLOADS)) return 'path traversal';
  if (!fs.existsSync(rel)) return 'missing file';
  const head = fs.readFileSync(rel).subarray(0, 64).toString('utf8');
  if (/\.svg$/i.test(rel) && !head.includes('<svg')) return 'not an svg';
  return null;
}

const remoteCache = new Map();
async function checkRemote(url) {
  if (!/^https:\/\//.test(url)) return 'not https';
  if (remoteCache.has(url)) return remoteCache.get(url);
  let err = null;
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(10000) });
    if (!res.ok) err = `HTTP ${res.status}`;
    else if (!String(res.headers.get('content-type')).startsWith('image/')) err = `content-type ${res.headers.get('content-type')}`;
    res.body?.cancel?.();
  } catch (e) { err = e.message; }
  remoteCache.set(url, err);
  return err;
}

async function validate({ fix = false } = {}) {
  fs.mkdirSync(path.join(PUBLIC, 'products'), { recursive: true });
  if (!fs.existsSync(path.join(PUBLIC, 'products/fallback.svg'))) fs.writeFileSync(path.join(PUBLIC, 'products/fallback.svg'), productSvg('box', '#94a3b8', { label: 'Image unavailable' }));
  const broken = [];
  let checked = 0;
  const check = async (url) => { checked += 1; return url.startsWith('/') ? checkLocal(url) : checkRemote(url); };
  const products = await Product.find().select('sku images variants.sku variants.image').lean();
  for (const p of products) {
    const fixes = {};
    for (const [i, img] of p.images.entries()) {
      const e = await check(img.url); // eslint-disable-line no-await-in-loop
      if (e) { broken.push({ type: 'product', sku: p.sku, url: img.url, error: e }); fixes[`images.${i}.url`] = FALLBACK; fixes[`images.${i}.isFallback`] = true; }
    }
    for (const [i, v] of p.variants.entries()) {
      if (!v.image) continue;
      const e = await check(v.image); // eslint-disable-line no-await-in-loop
      if (e) { broken.push({ type: 'variant', sku: v.sku, url: v.image, error: e }); fixes[`variants.${i}.image`] = FALLBACK; }
    }
    if (fix && Object.keys(fixes).length) await Product.updateOne({ _id: p._id }, { $set: fixes }); // eslint-disable-line no-await-in-loop
  }
  for (const [Model, field, type] of [[Category, 'image', 'category'], [Brand, 'logo', 'brand'], [Banner, 'image', 'banner']]) {
    const docs = await Model.find({ [field]: { $exists: true, $ne: null } }).select(field).lean(); // eslint-disable-line no-await-in-loop
    for (const d of docs) {
      const e = await check(d[field]); // eslint-disable-line no-await-in-loop
      if (e) { broken.push({ type, id: String(d._id), url: d[field], error: e }); if (fix) await Model.updateOne({ _id: d._id }, { [field]: FALLBACK }); } // eslint-disable-line no-await-in-loop
    }
  }
  return { checked, broken: broken.length, sample: broken.slice(0, 25), fixed: fix ? broken.length : 0 };
}

if (require.main === module) {
  (async () => {
    await connectDB();
    const r = await validate({ fix: process.argv.includes('--fix') });
    console.log(JSON.stringify(r, null, 2)); // eslint-disable-line no-console
    await disconnectDB();
    process.exit(r.broken && !process.argv.includes('--fix') ? 1 : 0);
  })().catch((e) => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
}

module.exports = validate;
