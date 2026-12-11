'use strict';
const Review = require('../models/Review');
const Product = require('../models/Product');
const User = require('../models/User');
const Order = require('../models/Order');
const { mulberry32 } = require('./productGenerator');
const { recomputeRating } = require('../services/reviewService');

const TITLES = {
  5: ['Absolutely love it', 'Excellent quality', 'Worth every rupee', 'Exceeded expectations', 'Highly recommend'],
  4: ['Very good', 'Good value for money', 'Nice product', 'Happy with the purchase', 'Solid choice'],
  3: ['Decent', 'Average, does the job', 'Okay for the price', 'Mixed feelings'],
  2: ['Not great', 'Below expectations', 'Could be better'],
  1: ['Disappointed', 'Did not work for me', 'Poor quality'],
};
const BODIES = {
  5: ['The quality is outstanding and it looks exactly like the pictures. Delivery was quick too.', 'Fits perfectly and feels premium. Would definitely buy again from this brand.', 'Great build quality and finish. Using it daily and very satisfied.'],
  4: ['Good product overall. Packaging could be better but the item itself is great.', 'Comfortable and well made. Slightly different shade than expected but I like it.', 'Works as described. Good value at this price point.'],
  3: ['It is okay. Material is average but acceptable for the price.', 'Does the job but nothing special. Expected slightly better finishing.'],
  2: ['Quality felt cheaper than expected. Sizing was a little off.', 'Not very durable, started showing wear within weeks.'],
  1: ['Product was not as described. Initiated a return.', 'Stopped working after a few days, very disappointed.'],
};

/**
 * Approved reviews from demo customers. Verified-purchase is set only when the reviewer actually
 * has a delivered order containing the product. Product rating summaries are recomputed from reviews.
 */
async function seedReviews() {
  if ((await Review.estimatedDocumentCount()) > 0) {
    return { skipped: true, existing: await Review.countDocuments() };
  }
  const rnd = mulberry32(99);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const users = await User.find({ role: 'customer' }).select('name').lean();
  const products = await Product.find({ status: 'active', deletedAt: null }).select('_id salesCount').lean();
  const delivered = await Order.find({ status: { $in: ['delivered', 'returned', 'refunded'] } }).select('user items.product').lean();
  const purchased = new Set(delivered.flatMap((o) => o.items.map((i) => `${o.user}:${i.product}`)));
  const docs = [];
  for (const p of products) {
    if (rnd() < 0.22) continue; // some products have no reviews yet
    const quality = 3.2 + rnd() * 1.7; // product "true" quality
    const n = 1 + Math.floor(rnd() * 6 + (p.salesCount > 300 ? 4 : 0));
    const reviewers = [...users].sort(() => rnd() - 0.5).slice(0, n);
    for (const u of reviewers) {
      const rating = Math.max(1, Math.min(5, Math.round(quality + (rnd() - 0.5) * 2.2)));
      docs.push({
        product: p._id, user: u._id, userName: u.name, rating, title: pick(TITLES[rating]), body: pick(BODIES[rating]),
        isVerifiedPurchase: purchased.has(`${u._id}:${p._id}`), status: 'approved', helpfulCount: Math.floor(rnd() * 25),
        createdAt: new Date(Date.now() - Math.floor(rnd() * 120) * 86400000),
      });
    }
  }
  for (let i = 0; i < docs.length; i += 2000) await Review.insertMany(docs.slice(i, i + 2000), { ordered: false }); // eslint-disable-line no-await-in-loop
  const ids = [...new Set(docs.map((d) => String(d.product)))];
  for (let i = 0; i < ids.length; i += 50) await Promise.all(ids.slice(i, i + 50).map((id) => recomputeRating(id))); // eslint-disable-line no-await-in-loop
  return { reviews: docs.length, productsReviewed: ids.length, verified: docs.filter((d) => d.isVerifiedPurchase).length };
}

module.exports = seedReviews;
require('./seedUtils').cli('reviews', seedReviews, module);
