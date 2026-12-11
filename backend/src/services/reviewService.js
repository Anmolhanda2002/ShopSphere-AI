'use strict';
const mongoose = require('mongoose');
const Review = require('../models/Review');
const Product = require('../models/Product');
const Order = require('../models/Order');
const ApiError = require('../utils/ApiError');
const { buildPagination } = require('../utils/pagination');
const { sanitizeText } = require('../utils/text');

/** Recomputes the product's rating summary from approved reviews. */
async function recomputeRating(productId) {
  const rows = await Review.aggregate([
    { $match: { product: new mongoose.Types.ObjectId(String(productId)), status: 'approved' } },
    { $group: { _id: '$rating', n: { $sum: 1 } } },
  ]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let count = 0;
  let sum = 0;
  for (const r of rows) { distribution[r._id] = r.n; count += r.n; sum += r._id * r.n; }
  const average = count ? Math.round((sum / count) * 10) / 10 : 0;
  await Product.updateOne({ _id: productId }, { rating: { average, count, distribution } });
}

async function listForProduct(productId, { page = 1, limit = 10, sort = 'recent', rating, withImages } = {}) {
  if (!mongoose.isValidObjectId(productId)) throw ApiError.badRequest('Invalid product id');
  const filter = { product: productId, status: 'approved' };
  if (rating) filter.rating = Number(rating);
  if (withImages) filter['images.0'] = { $exists: true };
  const sortMap = { recent: { createdAt: -1 }, helpful: { helpfulCount: -1, createdAt: -1 }, highest: { rating: -1, createdAt: -1 }, lowest: { rating: 1, createdAt: -1 } };
  const [items, total, product] = await Promise.all([
    Review.find(filter).select('-reports -helpfulVoters').sort(sortMap[sort] || sortMap.recent).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
    Product.findById(productId).select('rating').lean(),
  ]);
  return { items, pagination: buildPagination(page, limit, total), summary: product?.rating || null };
}

async function create(user, { productId, rating, title, body, images = [] }) {
  const product = await Product.findOne({ _id: productId, deletedAt: null }).select('_id').lean();
  if (!product) throw ApiError.notFound('Product not found');
  // Verified purchase only when the customer has a delivered order containing the product.
  const order = await Order.findOne({ user: user.id, 'items.product': product._id, status: { $in: ['delivered', 'return_requested', 'returned', 'refund_initiated', 'refunded'] } }).select('_id').lean();
  try {
    return await Review.create({
      product: product._id, user: user.id, userName: user.name, order: order?._id, rating, title: sanitizeText(title, 120), body: sanitizeText(body, 3000),
      images, isVerifiedPurchase: Boolean(order), status: 'pending',
    });
  } catch (e) {
    if (e.code === 11000) throw ApiError.conflict('You have already reviewed this product. Edit your existing review instead.');
    throw e;
  }
}

async function update(user, id, data) {
  const review = await Review.findById(id);
  if (!review || String(review.user) !== String(user.id)) throw ApiError.notFound('Review not found');
  if (data.rating) review.rating = data.rating;
  if (data.title !== undefined) review.title = sanitizeText(data.title, 120);
  if (data.body !== undefined) review.body = sanitizeText(data.body, 3000);
  if (data.images) review.images = data.images;
  const wasApproved = review.status === 'approved';
  review.status = 'pending'; // edits are re-moderated
  await review.save();
  if (wasApproved) await recomputeRating(review.product);
  return review;
}

async function remove(user, id) {
  const review = await Review.findById(id);
  if (!review) throw ApiError.notFound('Review not found');
  if (String(review.user) !== String(user.id) && !user.permissions.includes('reviews:moderate')) throw ApiError.notFound('Review not found');
  await review.deleteOne();
  await recomputeRating(review.product);
}

async function voteHelpful(user, id) {
  const res = await Review.updateOne({ _id: id, status: 'approved', user: { $ne: user.id }, helpfulVoters: { $ne: user.id } }, { $addToSet: { helpfulVoters: user.id }, $inc: { helpfulCount: 1 } });
  if (!res.modifiedCount) throw ApiError.badRequest('You have already voted or cannot vote on this review');
  return Review.findById(id).select('helpfulCount').lean();
}

async function report(user, id, reason) {
  const res = await Review.updateOne({ _id: id, 'reports.user': { $ne: user.id } }, { $push: { reports: { user: user.id, reason: sanitizeText(reason, 300) } }, $inc: { reportCount: 1 } });
  if (!res.matchedCount) throw ApiError.badRequest('Already reported');
}

async function myReviews(userId) {
  return Review.find({ user: userId }).populate('product', 'name slug images').sort({ createdAt: -1 }).lean();
}

// ---- moderation ----
async function adminList({ status = 'pending', reported, page = 1, limit = 25 }) {
  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (reported === 'true') filter.reportCount = { $gt: 0 };
  const [items, total] = await Promise.all([
    Review.find(filter).populate('product', 'name slug').populate('user', 'name email').sort({ reportCount: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function moderate(id, { status, note }) {
  const review = await Review.findByIdAndUpdate(id, { status, moderationNote: note }, { returnDocument: 'after' });
  if (!review) throw ApiError.notFound('Review not found');
  await recomputeRating(review.product);
  return review;
}

module.exports = { listForProduct, create, update, remove, voteHelpful, report, myReviews, adminList, moderate, recomputeRating };
