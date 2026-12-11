'use strict';
const fs = require('fs');
const path = require('path');
const { TEMPLATES, SIZES, COLOR_HEX } = require('./data/catalogData');
const { productSvg } = require('./svgArt');
const { slugify } = require('../utils/text');
const { discountPercent } = require('../utils/money');

/** Deterministic PRNG so every seed run produces the same catalog (repeatable, upsert by SKU). */
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IMAGE_DIR = path.resolve(__dirname, '../../public/products');
const imageUrl = (shape, color, alt) => `/static/products/${shape}-${slugify(color || 'default')}${alt ? '-alt' : ''}.svg`;

function ensureImage(shape, color, alt) {
  const file = path.join(IMAGE_DIR, `${shape}-${slugify(color || 'default')}${alt ? '-alt' : ''}.svg`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, productSvg(shape, COLOR_HEX[color] || '#64748b', { alt }));
  return file;
}

const GENDER_LABEL = { men: "Men's", women: "Women's", kids: "Kids'", unisex: 'Unisex', null: '' };
/** Psychological price points in rupees (349, 1299, 24999), returned in paise. */
const price99 = (rupees) => (rupees < 1000 ? Math.max(99, Math.round(rupees / 50) * 50 - 1) : Math.round(rupees / 100) * 100 - 1) * 100;
const round99 = (paise) => price99(paise / 100);
const colorCode = (c) => String(c).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
const code = (s, n = 3) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, n).padEnd(n, 'X');

function sizesFor(tpl, gender, rnd, pickSubset) {
  if (tpl.sizesKey === 'free') return SIZES.free;
  if (tpl.sizesKey === 'waist') return pickSubset(gender === 'kids' ? ['22', '24', '26', '28'] : SIZES.waist, 4, 6);
  if (tpl.sizesKey === 'shoe') {
    if (gender === 'women') return pickSubset(SIZES.ukWomen, 4, 6);
    if (gender === 'kids') return pickSubset(SIZES.ukKids, 4, 6);
    return pickSubset(SIZES.uk, 4, 6);
  }
  if (tpl.root === 'fashion' || tpl.sub === 'sportswear') return gender === 'kids' ? pickSubset(SIZES.kids, 3, 5) : pickSubset(SIZES.adult, 4, 6);
  return [null];
}

const DESCRIPTION_OPENERS = [
  (p) => `The ${p.name} is designed for everyday comfort and lasting quality.`,
  (p) => `Meet the ${p.name} — a dependable pick from ${p.brand}.`,
  (p) => `Crafted by ${p.brand}, the ${p.noun.toLowerCase()} balances style and practicality.`,
  (p) => `Upgrade your collection with the ${p.name}.`,
  (p) => `${p.brand} brings you the ${p.noun.toLowerCase()} built for real-world use.`,
];

function describe(p, attrs, material, rnd) {
  const opener = DESCRIPTION_OPENERS[Math.floor(rnd() * DESCRIPTION_OPENERS.length)](p);
  const attrSentence = Object.entries(attrs).slice(0, 4).map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${v}`).join(', ');
  const parts = [opener];
  if (material) parts.push(`Made with ${material.toLowerCase()} for a premium feel.`);
  if (attrSentence) parts.push(`Key details — ${attrSentence}.`);
  parts.push(p.care || 'Backed by easy returns and fast delivery across India.');
  return parts.join(' ');
}

/**
 * Generates the full catalog deterministically.
 * @returns {Array<object>} product documents (prices in paise) with category/brand references by slug/name.
 */
function generateProducts() {
  const rnd = mulberry32(20261201);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const pickSubset = (arr, min, max) => {
    const n = Math.min(arr.length, min + Math.floor(rnd() * (max - min + 1)));
    const start = Math.floor(rnd() * (arr.length - n + 1));
    return arr.slice(start, start + n);
  };
  const shuffleTake = (arr, n) => [...arr].sort(() => rnd() - 0.5).slice(0, n);
  fs.mkdirSync(IMAGE_DIR, { recursive: true });

  const products = [];
  const names = new Set();
  const now = Date.now();

  TEMPLATES.forEach((tpl, ti) => {
    for (let i = 0; i < tpl.count; i += 1) {
      const gender = tpl.genders[i % tpl.genders.length];
      const brand = tpl.brands[i % tpl.brands.length];
      let name;
      let noun;
      let attempts = 0;
      let material = tpl.materials?.length ? pick(tpl.materials) : undefined;
      const attrs = {};
      for (const [k, pool] of Object.entries(tpl.attrs || {})) attrs[k] = pick(pool);
      let author;
      do {
        attempts += 1;
        if (tpl.bookTitles) {
          noun = tpl.bookTitles[(i + attempts - 1) % tpl.bookTitles.length];
          author = tpl.authors[(i * 3 + attempts) % tpl.authors.length];
          name = noun;
        } else if (tpl.series) {
          noun = tpl.nouns[(i + attempts) % tpl.nouns.length];
          name = `${brand} ${tpl.series[(i * 7 + attempts * 3) % tpl.series.length]} ${noun}`;
        } else {
          noun = pick(tpl.nouns);
          const adj = pick(tpl.adjectives);
          const withMaterial = material && rnd() > 0.45 && !noun.toLowerCase().includes(material.toLowerCase()) && !adj.toLowerCase().includes(material.toLowerCase());
          name = [brand, GENDER_LABEL[gender], adj, withMaterial ? material : null, noun].filter(Boolean).join(' ');
        }
        if (attempts > 6) name = `${name} ${String.fromCharCode(65 + (attempts % 26))}${i}`;
      } while (names.has(name.toLowerCase()) && attempts < 40);
      names.add(name.toLowerCase());

      const sku = `${code(brand, 2)}-${code(tpl.sub, 3)}-${String(ti).padStart(2, '0')}${String(i).padStart(3, '0')}`;
      const [minP, maxP] = tpl.price;
      const skew = rnd() ** 1.6; // more products at the affordable end
      const basePrice = price99(minP + (maxP - minP) * skew);
      const discount = pick([0, 0, 10, 15, 20, 25, 30, 35, 40, 50, 60]);
      const compareAt = (p) => (discount ? Math.max(p, round99(p / (1 - discount / 100))) : p);

      const colorPool = tpl.colors?.length ? tpl.colors : [];
      const colors = colorPool.length ? shuffleTake(colorPool, tpl.root === 'electronics' ? 1 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 3)) : [null];
      const shape = tpl.shape;
      const variants = [];
      const stockFor = () => (rnd() < 0.08 ? 0 : Math.floor(rnd() * 45) + 1);
      const outOfStockProduct = rnd() < 0.03;

      if (tpl.variantMode === 'storage') {
        const startTier = Math.floor(rnd() * Math.max(1, tpl.storageTiers.length - 2));
        const tiers = tpl.storageTiers.slice(startTier, startTier + 2 + Math.floor(rnd() * 2));
        for (const c of colors) {
          for (const [ram, storage, extra] of tiers) {
            const price = round99(basePrice + extra * 100);
            variants.push({ sku: `${sku}-${colorCode(c || 'STD')}-${ram.replace('GB', '')}-${storage.replace(/GB|TB/, (m) => (m === 'TB' ? 'T' : ''))}`, color: c || undefined, colorHex: c ? COLOR_HEX[c] : undefined, attributes: { ram, storage }, price, compareAtPrice: compareAt(price), stock: outOfStockProduct ? 0 : stockFor(), image: imageUrl(shape, c || 'Black') });
          }
        }
      } else if (tpl.variantMode === 'bed') {
        const bedSizes = pickSubset(SIZES.bed, 2, 4);
        for (const c of colors) {
          bedSizes.forEach((sz, k) => {
            const price = round99(basePrice * (1 + k * 0.25));
            variants.push({ sku: `${sku}-${colorCode(c)}-${code(sz, 2)}`, color: c, colorHex: COLOR_HEX[c], size: sz, price, compareAtPrice: compareAt(price), stock: outOfStockProduct ? 0 : stockFor(), image: imageUrl(shape, c) });
          });
        }
      } else if (tpl.variantMode === 'book') {
        const cover = pick(['Navy', 'Maroon', 'Teal', 'Green', 'Charcoal', 'Mustard', 'Purple', 'Brown']);
        colors.splice(0, colors.length, cover);
        const formats = rnd() > 0.5 ? ['Paperback', 'Hardcover'] : ['Paperback'];
        formats.forEach((fmt) => {
          const price = round99(fmt === 'Hardcover' ? basePrice * 1.45 : basePrice);
          variants.push({ sku: `${sku}-${fmt === 'Hardcover' ? 'HC' : 'PB'}`, color: undefined, attributes: { format: fmt }, price, compareAtPrice: compareAt(price), stock: outOfStockProduct ? 0 : stockFor(), image: imageUrl(shape, cover) });
        });
        attrs.author = author;
        attrs.pages = String(180 + Math.floor(rnd() * 420));
        attrs.publisher = brand;
      } else {
        const sizes = sizesFor(tpl, gender, rnd, pickSubset);
        for (const c of colors) {
          for (const sz of sizes) {
            const price = basePrice;
            variants.push({ sku: [sku, c && colorCode(c), sz && sz.replace(/[^A-Za-z0-9]/g, '').toUpperCase()].filter(Boolean).join('-'), color: c || undefined, colorHex: c ? COLOR_HEX[c] : undefined, size: sz || undefined, price, compareAtPrice: compareAt(price), stock: outOfStockProduct ? 0 : stockFor(), image: imageUrl(shape, c || 'Grey') });
          }
        }
      }

      const primaryColors = colors.filter(Boolean).length ? colors.filter(Boolean) : ['Grey'];
      const images = [];
      primaryColors.slice(0, 3).forEach((c, k) => {
        ensureImage(shape, c, false);
        images.push({ url: imageUrl(shape, c), alt: `${name}${c ? ` in ${c}` : ''}`, isFallback: true });
        if (k === 0) { ensureImage(shape, c, true); images.push({ url: imageUrl(shape, c, true), alt: `${name} — alternate view`, isFallback: true }); }
      });

      if (material) attrs.material = material;
      if (gender && gender !== 'unisex' && tpl.root === 'fashion') attrs.gender = gender;
      const p = { name, brand, noun, care: tpl.root === 'electronics' ? `Comes with ${tpl.warranty || '1 year warranty'}.` : undefined };
      const description = describe(p, attrs, material, rnd);
      const ageDays = Math.floor(rnd() * 200);
      const popularity = rnd() ** 3;
      const keywords = [...new Set([...(tpl.keywords || []), tpl.sub.replace(/-/g, ' '), noun.toLowerCase(), ...(material ? [material.toLowerCase()] : []), ...primaryColors.map((c) => c.toLowerCase()), ...(gender && gender !== 'unisex' ? [gender] : [])])];

      products.push({
        name,
        slug: slugify(name),
        sku,
        brandName: brand,
        subcategorySlug: tpl.sub,
        rootSlug: tpl.root,
        gender: gender || null,
        shortDescription: description.split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.'),
        description,
        images,
        attributes: attrs,
        variants,
        tags: keywords.slice(0, 8),
        searchKeywords: keywords,
        seo: { title: `${name} | Buy Online at ShopSphere`, description: description.slice(0, 155) },
        status: 'active',
        isFeatured: rnd() < 0.06,
        isNewArrival: ageDays < 30,
        salesCount: Math.floor(popularity * 900),
        viewCount: Math.floor(popularity * 9000 + rnd() * 300),
        warranty: tpl.warranty,
        returnPolicyDays: tpl.returnDays ?? 7,
        sizeGuide: tpl.sizesKey === 'shoe' ? 'UK sizing. If you are between sizes, choose the larger size.' : (tpl.root === 'fashion' ? 'Measure your chest/waist and compare with the size chart: S 36-38", M 38-40", L 40-42", XL 42-44", XXL 44-46".' : undefined),
        createdAt: new Date(now - ageDays * 86400000),
        _discount: discountPercent(variants[0].price, variants[0].compareAtPrice),
      });
    }
  });

  // Best sellers: top 8% by sales.
  const threshold = [...products].sort((a, b) => b.salesCount - a.salesCount)[Math.floor(products.length * 0.08)].salesCount;
  for (const p of products) p.isBestseller = p.salesCount >= threshold && p.salesCount > 0;
  return products;
}

module.exports = { generateProducts, mulberry32, IMAGE_DIR, ensureImage, imageUrl };
