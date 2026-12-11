'use strict';
const env = require('../config/env');
const Product = require('../models/Product');
const Category = require('../models/Category');
const ContentBlock = require('../models/ContentBlock');
const cache = require('./cacheService');

const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/** XML sitemap of public storefront URLs (products, categories, static pages). */
async function sitemap() {
  return cache.wrap('seo:sitemap', 3600, async () => {
    const base = env.CLIENT_URL.replace(/\/$/, '');
    const [products, categories, pages] = await Promise.all([
      Product.find({ status: 'active', deletedAt: null }).select('slug updatedAt').lean(),
      Category.find({ isActive: true }).select('slug updatedAt').lean(),
      ContentBlock.find({ kind: 'page', isActive: true }).select('key updatedAt').lean(),
    ]);
    const urls = [
      { loc: `${base}/`, priority: '1.0' },
      { loc: `${base}/products`, priority: '0.8' },
      ...categories.map((c) => ({ loc: `${base}/products?category=${c.slug}`, lastmod: c.updatedAt, priority: '0.7' })),
      ...products.map((p) => ({ loc: `${base}/products/${p.slug}`, lastmod: p.updatedAt, priority: '0.6' })),
      ...pages.map((p) => ({ loc: `${base}/pages/${p.key}`, lastmod: p.updatedAt, priority: '0.3' })),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n')}\n</urlset>`;
  });
}

function robots() {
  const base = env.CLIENT_URL.replace(/\/$/, '');
  return `User-agent: *\nAllow: /\nDisallow: /account\nDisallow: /checkout\nDisallow: /cart\nSitemap: ${env.PUBLIC_API_URL}/sitemap.xml\n# Storefront: ${base}\n`;
}

module.exports = { sitemap, robots };
