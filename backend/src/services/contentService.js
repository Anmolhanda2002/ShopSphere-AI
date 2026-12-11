'use strict';
const ContentBlock = require('../models/ContentBlock');
const Banner = require('../models/Banner');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const NewsletterSubscriber = require('../models/NewsletterSubscriber');
const ApiError = require('../utils/ApiError');
const cache = require('./cacheService');
const productService = require('./productService');
const couponService = require('./couponService');
const { sha256, randomToken } = require('../utils/crypto');

const activeWindow = (now = new Date()) => ({ isActive: true, $and: [{ $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $exists: false } }, { endsAt: { $gt: now } }] }] });

async function getSettings() {
  return cache.wrap('home:settings', 120, async () => {
    const blocks = await ContentBlock.find({ kind: 'setting', isActive: true }).lean();
    return Object.fromEntries(blocks.map((b) => [b.key, b.config]));
  });
}

/** Resolves every admin-managed home section into renderable data. */
async function getHome() {
  return cache.wrap('home:page', 60, async () => {
    const [sections, banners, settings] = await Promise.all([
      ContentBlock.find({ kind: 'home_section', isActive: true }).sort({ sortOrder: 1 }).lean(),
      Banner.find(activeWindow()).sort({ sortOrder: 1 }).lean(),
      getSettings(),
    ]);
    const bannersBy = (placement) => banners.filter((b) => b.placement === placement);
    const resolved = [];
    for (const s of sections) {
      const base = { id: s._id, key: s.key, type: s.sectionType, title: s.title, config: s.config };
      switch (s.sectionType) {
        case 'hero': resolved.push({ ...base, banners: bannersBy('hero') }); break;
        case 'promo_banners': resolved.push({ ...base, banners: bannersBy('promo') }); break;
        case 'seasonal': {
          // eslint-disable-next-line no-await-in-loop
          const cats = s.config?.categorySlugs?.length ? await Category.find({ slug: { $in: s.config.categorySlugs }, isActive: true }).select('name slug image').lean() : [];
          resolved.push({ ...base, banners: bannersBy('seasonal'), categories: cats });
          break;
        }
        case 'offers': {
          // eslint-disable-next-line no-await-in-loop
          const [deals, coupons] = await Promise.all([productService.listByFlag('deals', s.config?.limit || 8), couponService.listPublic()]);
          resolved.push({ ...base, banners: bannersBy('offer'), products: deals, coupons });
          break;
        }
        case 'featured_categories': {
          const q = s.config?.slugs?.length ? { slug: { $in: s.config.slugs } } : { isFeatured: true };
          // eslint-disable-next-line no-await-in-loop
          const cats = await Category.find({ ...q, isActive: true }).select('name slug image productCount').sort({ sortOrder: 1 }).limit(12).lean();
          resolved.push({ ...base, categories: cats });
          break;
        }
        case 'product_rail': {
          // eslint-disable-next-line no-await-in-loop
          const products = await productService.listByFlag(s.config?.source || 'trending', s.config?.limit || 12);
          resolved.push({ ...base, products, viewAllLink: s.config?.viewAllLink || '/products' });
          break;
        }
        case 'brands': {
          // eslint-disable-next-line no-await-in-loop
          const brands = await Brand.find({ isActive: true, isFeatured: true }).select('name slug logo').limit(16).lean();
          resolved.push({ ...base, brands });
          break;
        }
        default: resolved.push(base); // recently_viewed, recommended, testimonials, newsletter: config-driven / fetched client-side
      }
    }
    return { settings, sections: resolved };
  });
}

async function getPage(slug) {
  const page = await ContentBlock.findOne({ kind: 'page', key: slug, isActive: true }).select('key title body seo updatedAt').lean();
  if (!page) throw ApiError.notFound('Page not found');
  return page;
}

async function invalidate() { await cache.delPrefix('home:'); }

// ---- admin ----
async function adminList(kind) {
  return ContentBlock.find(kind ? { kind } : {}).sort({ kind: 1, sortOrder: 1, key: 1 }).lean();
}

async function upsertBlock(kind, key, data, actor) {
  const doc = await ContentBlock.findOneAndUpdate({ kind, key }, { $set: { ...data, kind, key, updatedBy: actor?._id } }, { upsert: true, returnDocument: 'after', runValidators: true });
  await invalidate();
  return doc;
}

async function deleteBlock(id) {
  await ContentBlock.deleteOne({ _id: id });
  await invalidate();
}

async function reorderSections(items) {
  await ContentBlock.bulkWrite(items.map(({ id, sortOrder }) => ({ updateOne: { filter: { _id: id, kind: 'home_section' }, update: { sortOrder } } })));
  await invalidate();
}

const listBanners = () => Banner.find().sort({ placement: 1, sortOrder: 1 }).lean();
async function createBanner(data) { const b = await Banner.create(data); await invalidate(); return b; }
async function updateBanner(id, data) {
  const b = await Banner.findByIdAndUpdate(id, data, { returnDocument: 'after', runValidators: true });
  if (!b) throw ApiError.notFound('Banner not found');
  await invalidate();
  return b;
}
async function deleteBanner(id) { await Banner.deleteOne({ _id: id }); await invalidate(); }

// ---- newsletter ----
async function subscribe(email, source = 'footer') {
  const token = randomToken(16);
  await NewsletterSubscriber.updateOne({ email: email.toLowerCase() }, { $set: { status: 'subscribed', source, unsubscribeTokenHash: sha256(token) } }, { upsert: true });
  return { subscribed: true };
}
async function unsubscribe(email) {
  await NewsletterSubscriber.updateOne({ email: email.toLowerCase() }, { status: 'unsubscribed' });
}

module.exports = { getSettings, getHome, getPage, adminList, upsertBlock, deleteBlock, reorderSections, listBanners, createBanner, updateBanner, deleteBanner, subscribe, unsubscribe, invalidate };
