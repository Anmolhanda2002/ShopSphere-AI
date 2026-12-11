'use strict';
const env = require('../config/env');
const logger = require('../config/logger');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Order = require('../models/Order');
const Wishlist = require('../models/Wishlist');
const Product = require('../models/Product');
const { emitToUser } = require('../sockets/io');
const { createQueue } = require('../queues/queueFactory');
const { sendEmail } = require('../integrations/email/emailService');
const sms = require('../integrations/sms/smsService');
const { bus, EVENTS } = require('../events/eventBus');
const { buildPagination } = require('../utils/pagination');
const { formatINR } = require('../utils/money');

/** Delivery job: email / SMS / Expo push, each respecting the user's channel preferences. */
async function deliver(job) {
  const { userId, title, body, link, channels } = job.data;
  const user = await User.findById(userId).select('email phone pushTokens preferences').lean();
  if (!user) return;
  const prefs = user.preferences?.notifications || {};
  if (channels.includes('email') && prefs.email !== false) {
    await sendEmail({ to: user.email, subject: title, title, lines: [body], cta: link ? { label: 'View details', url: `${env.CLIENT_URL}${link}` } : undefined });
  }
  if (channels.includes('sms') && prefs.sms && user.phone && sms.isEnabled()) {
    await sms.sendSms(user.phone, `${title}: ${body}`);
  }
  if (channels.includes('push') && prefs.push !== false) {
    const expoTokens = (user.pushTokens || []).filter((t) => t.platform === 'expo').map((t) => t.token);
    if (expoTokens.length) {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(env.EXPO_PUSH_ACCESS_TOKEN ? { Authorization: `Bearer ${env.EXPO_PUSH_ACCESS_TOKEN}` } : {}) },
        body: JSON.stringify(expoTokens.map((to) => ({ to, title, body, data: { link }, sound: 'default' }))),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`Expo push failed with ${res.status}`);
      const json = await res.json().catch(() => ({}));
      // Remove tokens Expo reports as no longer registered.
      const dead = (json.data || []).map((r, i) => (r.details?.error === 'DeviceNotRegistered' ? expoTokens[i] : null)).filter(Boolean);
      if (dead.length) await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token: { $in: dead } } } });
    }
  }
}

const queue = createQueue('notifications', deliver, { attempts: 3, backoffMs: 5000 });

/**
 * Creates an in-app notification (if enabled), pushes it over Socket.IO in real time and queues
 * out-of-band delivery. `channels` lists the channels this notification type is eligible for.
 */
async function notify(userId, { type, title, body, link, data, channels = ['inApp', 'email', 'push'] }) {
  if (!userId) return null;
  const user = await User.findById(userId).select('preferences').lean();
  if (!user) return null;
  const prefs = user.preferences?.notifications || {};
  let doc = null;
  if (prefs.inApp !== false && channels.includes('inApp')) {
    doc = await Notification.create({ user: userId, type, title, body, link, data, channels: channels.map((c) => ({ channel: c, status: 'queued' })) });
    emitToUser(userId, 'notification:new', doc.toObject());
  }
  const outOfBand = channels.filter((c) => c !== 'inApp');
  if (outOfBand.length && !env.isTest) await queue.add('deliver', { userId: String(userId), title, body, link, channels: outOfBand });
  return doc;
}

async function list(userId, { page = 1, limit = 20, unread } = {}) {
  const filter = { user: userId };
  if (unread) filter.readAt = null;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: userId, readAt: null }),
  ]);
  return { items, pagination: buildPagination(page, limit, total), unreadCount };
}

async function markRead(userId, id) {
  await Notification.updateOne({ _id: id, user: userId }, { readAt: new Date() });
}
async function markAllRead(userId) {
  await Notification.updateMany({ user: userId, readAt: null }, { readAt: new Date() });
}

// ---------- domain event listeners ----------
const STATUS_MESSAGES = {
  confirmed: ['order_confirmed', 'Order confirmed', (o) => `Your order ${o.orderNumber} of ${formatINR(o.pricing.total)} is confirmed.`],
  shipped: ['order_shipped', 'Order shipped', (o) => `Your order ${o.orderNumber} has shipped${o.tracking?.carrier ? ` via ${o.tracking.carrier}` : ''}.`],
  out_for_delivery: ['order_shipped', 'Out for delivery', (o) => `Your order ${o.orderNumber} is out for delivery today.`],
  delivered: ['order_delivered', 'Order delivered', (o) => `Your order ${o.orderNumber} was delivered. Enjoy!`],
  cancelled: ['order_cancelled', 'Order cancelled', (o) => `Your order ${o.orderNumber} was cancelled.${o.cancelReason ? ` Reason: ${o.cancelReason}` : ''}`],
  refunded: ['refunded', 'Refund completed', (o) => `The refund for order ${o.orderNumber} has been processed.`],
};

function registerListeners() {
  bus.on(EVENTS.ORDER_STATUS_CHANGED, async ({ orderId, status }) => {
    const o = await Order.findById(orderId).lean();
    if (!o?.user) return;
    emitToUser(o.user, 'order:updated', { orderId: o._id, orderNumber: o.orderNumber, status: o.status });
    const m = STATUS_MESSAGES[status];
    if (m) await notify(o.user, { type: m[0], title: m[1], body: m[2](o), link: `/account/orders/${o._id}`, data: { orderId: o._id }, channels: ['inApp', 'email', 'push', 'sms'] });
  });
  bus.on(EVENTS.PAYMENT_CAPTURED, async ({ orderId }) => {
    const o = await Order.findById(orderId).lean();
    if (o?.user) await notify(o.user, { type: 'payment_success', title: 'Payment successful', body: `We received ${formatINR(o.pricing.total)} for order ${o.orderNumber}.`, link: `/account/orders/${o._id}` });
  });
  bus.on(EVENTS.PAYMENT_FAILED, async ({ orderId, reason }) => {
    const o = await Order.findById(orderId).lean();
    if (o?.user) await notify(o.user, { type: 'payment_failed', title: 'Payment failed', body: `Payment for order ${o.orderNumber} failed${reason ? `: ${reason}` : ''}. You can retry from your orders page.`, link: `/account/orders/${o._id}` });
  });
  bus.on(EVENTS.RETURN_DECIDED, async ({ orderId, decision }) => {
    const o = await Order.findById(orderId).lean();
    if (o?.user) await notify(o.user, { type: decision === 'approved' ? 'return_approved' : 'return_rejected', title: `Return ${decision}`, body: `Your return request for order ${o.orderNumber} was ${decision}.`, link: `/account/orders/${o._id}` });
  });
  bus.on(EVENTS.REFUND_INITIATED, async ({ orderId, amount }) => {
    const o = await Order.findById(orderId).lean();
    if (o?.user) await notify(o.user, { type: 'refund_initiated', title: 'Refund initiated', body: `A refund of ${formatINR(amount)} for order ${o.orderNumber} has been initiated.`, link: '/account/refunds' });
  });
  bus.on(EVENTS.STOCK_CHANGED, async ({ productId, backInStock }) => {
    if (!backInStock || !productId) return;
    const p = await Product.findById(productId).select('name slug').lean();
    const lists = await Wishlist.find({ 'items.product': productId }).select('user').limit(1000).lean();
    for (const wl of lists) {
      // eslint-disable-next-line no-await-in-loop
      await notify(wl.user, { type: 'back_in_stock', title: 'Back in stock', body: `${p.name} from your wishlist is back in stock.`, link: `/products/${p.slug}`, channels: ['inApp', 'push', 'email'] });
    }
  });
  bus.on(EVENTS.PRICE_CHANGED, async ({ productId, oldPrice, newPrice }) => {
    const p = await Product.findById(productId).select('name slug').lean();
    const lists = await Wishlist.find({ 'items.product': productId }).select('user').limit(1000).lean();
    for (const wl of lists) {
      // eslint-disable-next-line no-await-in-loop
      await notify(wl.user, { type: 'price_drop', title: 'Price drop', body: `${p.name} dropped from ${formatINR(oldPrice)} to ${formatINR(newPrice)}.`, link: `/products/${p.slug}`, channels: ['inApp', 'push'] });
    }
  });
  bus.on(EVENTS.SUPPORT_REPLY, async ({ userId, conversationId, preview }) => {
    await notify(userId, { type: 'support_reply', title: 'Support replied', body: preview, link: `/support?c=${conversationId}`, channels: ['inApp', 'push'] });
  });
  logger.debug('Notification listeners registered');
}

/** Broadcast a new offer to marketing-opted-in users (queued, respects preferences). */
async function broadcastOffer({ title, body, link }) {
  const users = await User.find({ role: 'customer', status: 'active', 'preferences.marketing': true }).select('_id').lean();
  for (const u of users) {
    // eslint-disable-next-line no-await-in-loop
    await notify(u._id, { type: 'new_offer', title, body, link, channels: ['inApp', 'push', 'email'] });
  }
  return users.length;
}

module.exports = { notify, list, markRead, markAllRead, registerListeners, broadcastOffer, queue };
