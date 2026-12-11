'use strict';
const { stringify } = require('csv-stringify/sync');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const Refund = require('../models/Refund');
const Category = require('../models/Category');
const AnalyticsEvent = require('../models/AnalyticsEvent');
const ApiError = require('../utils/ApiError');
const cache = require('./cacheService');
const { DEFAULT_LOW_STOCK } = require('./inventoryService');

const TZ = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60000;
const REVENUE_MATCH = { status: { $nin: ['cancelled', 'payment_failed'] }, $or: [{ paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] } }, { paymentMethod: 'cod' }] };

/** Start of the IST day containing `d`, as a UTC Date. */
function istDayStart(d) {
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_OFFSET_MS);
}

function resolveRange({ range = '30d', from, to } = {}) {
  const now = new Date();
  const today = istDayStart(now);
  switch (range) {
    case 'today': return { from: today, to: now, label: 'Today' };
    case 'yesterday': return { from: new Date(today.getTime() - 86400000), to: today, label: 'Yesterday' };
    case '7d': return { from: new Date(today.getTime() - 6 * 86400000), to: now, label: 'Last 7 days' };
    case '90d': return { from: new Date(today.getTime() - 89 * 86400000), to: now, label: 'Last 90 days' };
    case 'custom': {
      const f = new Date(from); const t = new Date(to);
      if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || f > t) throw ApiError.badRequest('Invalid custom date range');
      if (t - f > 366 * 86400000) throw ApiError.badRequest('Custom range cannot exceed one year');
      return { from: istDayStart(f), to: new Date(istDayStart(t).getTime() + 86400000 - 1), label: 'Custom range' };
    }
    case '30d':
    default: return { from: new Date(today.getTime() - 29 * 86400000), to: now, label: 'Last 30 days' };
  }
}

/** All figures are computed from database records for the requested range. */
async function dashboard(params) {
  const { from, to, label } = resolveRange(params);
  const key = `dashboard:${from.toISOString()}:${Math.floor(to.getTime() / 60000)}`;
  return cache.wrap(key, 60, async () => {
    const inRange = { createdAt: { $gte: from, $lte: to } };
    const [
      revenueAgg, ordersTotal, statusAgg, customersTotal, newCustomers, productsTotal, productsActive, outOfStock, lowStock,
      refundsAgg, bestSellers, categoryAgg, revenueByDate, recentOrders, recentCustomers, funnel,
    ] = await Promise.all([
      Order.aggregate([{ $match: { ...inRange, ...REVENUE_MATCH } }, { $group: { _id: null, revenue: { $sum: '$pricing.total' }, orders: { $sum: 1 } } }]),
      Order.countDocuments(inRange),
      Order.aggregate([{ $match: inRange }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'customer', ...inRange }),
      Product.countDocuments({ deletedAt: null }),
      Product.countDocuments({ deletedAt: null, status: 'active' }),
      Product.countDocuments({ deletedAt: null, status: 'active', totalStock: 0 }),
      Product.countDocuments({ deletedAt: null, status: 'active', totalStock: { $gt: 0, $lte: DEFAULT_LOW_STOCK * 2 } }),
      Refund.aggregate([{ $match: { ...inRange, status: 'processed' } }, { $group: { _id: null, amount: { $sum: '$amount' }, n: { $sum: 1 } } }]),
      Order.aggregate([
        { $match: { ...inRange, ...REVENUE_MATCH } }, { $unwind: '$items' },
        { $group: { _id: '$items.product', name: { $first: '$items.name' }, image: { $first: '$items.image' }, units: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
        { $sort: { units: -1 } }, { $limit: 10 },
      ]),
      Order.aggregate([
        { $match: { ...inRange, ...REVENUE_MATCH } }, { $unwind: '$items' },
        { $lookup: { from: 'categories', localField: 'items.category', foreignField: '_id', as: 'cat' } },
        { $addFields: { root: { $ifNull: [{ $first: { $first: '$cat.ancestors' } }, { $first: '$cat._id' }] } } },
        { $group: { _id: '$root', units: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
        { $sort: { revenue: -1 } }, { $limit: 8 },
      ]),
      Order.aggregate([
        { $match: { ...inRange, ...REVENUE_MATCH } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, revenue: { $sum: '$pricing.total' }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Order.find().sort({ createdAt: -1 }).limit(8).select('orderNumber status paymentStatus paymentMethod pricing.total createdAt user guestEmail').populate('user', 'name email').lean(),
      User.find({ role: 'customer' }).sort({ createdAt: -1 }).limit(8).select('name email createdAt orderCount totalSpent').lean(),
      AnalyticsEvent.aggregate([{ $match: inRange }, { $group: { _id: '$event', sessions: { $addToSet: '$sessionId' }, count: { $sum: 1 } } }, { $project: { count: 1, sessions: { $size: '$sessions' } } }]),
    ]);
    const cats = await Category.find({ _id: { $in: categoryAgg.map((c) => c._id) } }).select('name slug').lean();
    const catName = new Map(cats.map((c) => [String(c._id), c]));
    const statusCounts = Object.fromEntries(statusAgg.map((s) => [s._id, s.count]));
    const revenue = revenueAgg[0]?.revenue || 0;
    const paidOrders = revenueAgg[0]?.orders || 0;
    const refunds = refundsAgg[0]?.amount || 0;

    // Fill missing dates so charts show zero days honestly.
    const series = [];
    const byDate = new Map(revenueByDate.map((r) => [r._id, r]));
    for (let d = istDayStart(from); d <= to; d = new Date(d.getTime() + 86400000)) {
      const k = new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
      const r = byDate.get(k);
      series.push({ date: k, revenue: r?.revenue || 0, orders: r?.orders || 0 });
    }

    const f = Object.fromEntries(funnel.map((x) => [x._id, x]));
    const hasTracking = Boolean(f.product_viewed?.sessions);
    const conversion = hasTracking ? {
      sessionsViewingProducts: f.product_viewed?.sessions || 0,
      addToCartSessions: f.add_to_cart?.sessions || 0,
      checkoutSessions: f.checkout_started?.sessions || 0,
      purchaseSessions: f.purchase_completed?.sessions || 0,
      viewToCartRate: f.product_viewed?.sessions ? (f.add_to_cart?.sessions || 0) / f.product_viewed.sessions : 0,
      cartToPurchaseRate: f.add_to_cart?.sessions ? (f.purchase_completed?.sessions || 0) / f.add_to_cart.sessions : 0,
      searches: f.search_performed?.count || 0,
      voiceCommands: f.voice_command_executed?.count || 0,
      aiConversations: f.ai_conversation_started?.count || 0,
    } : null;

    return {
      range: { from, to, label },
      kpis: {
        revenue, netRevenue: revenue - refunds, refunds, totalOrders: ordersTotal, paidOrders,
        averageOrderValue: paidOrders ? Math.round(revenue / paidOrders) : 0,
        totalCustomers: customersTotal, newCustomers, totalProducts: productsTotal, activeProducts: productsActive,
        lowStockProducts: lowStock, outOfStockProducts: outOfStock,
        pendingOrders: (statusCounts.pending || 0) + (statusCounts.confirmed || 0) + (statusCounts.processing || 0) + (statusCounts.packed || 0),
        cancelledOrders: statusCounts.cancelled || 0,
        returnedOrders: (statusCounts.returned || 0) + (statusCounts.return_requested || 0) + (statusCounts.refund_initiated || 0) + (statusCounts.refunded || 0),
      },
      conversion,
      ordersByStatus: statusAgg.map((s) => ({ status: s._id, count: s.count })).sort((a, b) => b.count - a.count),
      revenueByDate: series,
      bestSellers: bestSellers.map((b) => ({ productId: b._id, name: b.name, image: b.image, units: b.units, revenue: b.revenue })),
      topCategories: categoryAgg.map((c) => ({ categoryId: c._id, name: catName.get(String(c._id))?.name || 'Unknown', units: c.units, revenue: c.revenue })),
      recentOrders,
      recentCustomers,
    };
  });
}

async function salesReportCsv(params) {
  const { from, to } = resolveRange(params);
  const rows = await Order.aggregate([
    { $match: { createdAt: { $gte: from, $lte: to }, ...REVENUE_MATCH } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, orders: { $sum: 1 }, gross: { $sum: '$pricing.subtotal' }, discount: { $sum: '$pricing.discount' }, shipping: { $sum: '$pricing.shipping' }, tax: { $sum: '$pricing.tax' }, total: { $sum: '$pricing.total' } } },
    { $sort: { _id: 1 } },
  ]);
  const r = (p) => (p / 100).toFixed(2);
  return stringify(rows.map((x) => ({ date: x._id, orders: x.orders, gross: r(x.gross), discount: r(x.discount), shipping: r(x.shipping), gstIncluded: r(x.tax), total: r(x.total) })), { header: true });
}

const TRACKABLE = ['product_viewed', 'search_performed', 'filter_applied', 'voice_command_executed', 'add_to_cart', 'checkout_started', 'purchase_completed', 'wishlist_updated', 'ai_conversation_started'];

async function track({ event, sessionId, platform, productId, properties }, userId) {
  if (!TRACKABLE.includes(event)) throw ApiError.badRequest('Unknown event');
  // Only allow a small, non-PII property set.
  const safeProps = {};
  for (const [k, v] of Object.entries(properties || {}).slice(0, 10)) {
    if (/email|phone|name|address|password|token/i.test(k)) continue;
    if (['string', 'number', 'boolean'].includes(typeof v)) safeProps[k] = typeof v === 'string' ? v.slice(0, 100) : v;
  }
  await AnalyticsEvent.create({ event, sessionId: String(sessionId || '').slice(0, 64), platform, product: productId, properties: safeProps, user: userId });
}

module.exports = { dashboard, salesReportCsv, track, resolveRange };
