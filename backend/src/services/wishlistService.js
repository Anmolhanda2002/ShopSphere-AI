'use strict';
const mongoose = require('mongoose');
const Wishlist = require('../models/Wishlist');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const cartService = require('./cartService');

async function get(userId) {
  const wl = await Wishlist.findOne({ user: userId }).lean();
  if (!wl || !wl.items.length) return { items: [] };
  const products = await Product.find({ _id: { $in: wl.items.map((i) => i.product) } })
    .select('name slug images brandName price compareAtPrice discountPercent rating inStock totalStock status deletedAt variants.sku variants.size variants.color variants.stock variants.price').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  return {
    items: wl.items.map((i) => {
      const p = byId.get(String(i.product));
      if (!p) return null;
      const available = p.status === 'active' && !p.deletedAt;
      return {
        product: { ...p, images: p.images?.slice(0, 1) },
        addedAt: i.addedAt,
        available,
        inStock: available && p.totalStock > 0,
        priceWhenAdded: i.priceWhenAdded,
        priceDrop: i.priceWhenAdded && p.price < i.priceWhenAdded ? i.priceWhenAdded - p.price : 0,
      };
    }).filter(Boolean),
  };
}

async function add(userId, productId) {
  if (!mongoose.isValidObjectId(productId)) throw ApiError.badRequest('Invalid product id');
  const p = await Product.findOne({ _id: productId, status: 'active', deletedAt: null }).select('price').lean();
  if (!p) throw ApiError.notFound('Product not found');
  await Wishlist.updateOne(
    { user: userId, 'items.product': { $ne: p._id } },
    { $push: { items: { $each: [{ product: p._id, priceWhenAdded: p.price, addedAt: new Date() }], $slice: -200 } } },
    { upsert: false },
  );
  if (!(await Wishlist.exists({ user: userId }))) await Wishlist.create({ user: userId, items: [{ product: p._id, priceWhenAdded: p.price }] }).catch((e) => { if (e.code !== 11000) throw e; });
  return get(userId);
}

async function remove(userId, productId) {
  await Wishlist.updateOne({ user: userId }, { $pull: { items: { product: productId } } });
  return get(userId);
}

async function moveToCart(userId, productId, variantSku) {
  await cartService.addItem({ userId }, { productId, variantSku, quantity: 1 });
  return remove(userId, productId);
}

module.exports = { get, add, remove, moveToCart };
