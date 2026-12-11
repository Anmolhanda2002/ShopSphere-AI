'use strict';
const Order = require('../models/Order');
const Payment = require('../models/Payment');
const User = require('../models/User');
const Address = require('../models/Address');
const Product = require('../models/Product');
const Category = require('../models/Category');
const { mulberry32 } = require('./productGenerator');
const { includedTax } = require('../utils/money');

/**
 * Historical demo orders (last 90 days) so dashboards and recommendations have real records to
 * compute from. These are genuine Order/Payment documents marked notes='seed-demo'. They do not
 * decrement current stock (they represent past sales). Skipped if seed orders already exist.
 */
async function seedOrders(count = 220) {
  if (await Order.exists({ notes: 'seed-demo' })) return { skipped: true, existing: await Order.countDocuments({ notes: 'seed-demo' }) };
  const rnd = mulberry32(777);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const customers = await User.find({ role: 'customer' }).lean();
  if (!customers.length) return { skipped: true, reason: 'no customers' };
  const products = await Product.find({ status: 'active', deletedAt: null }).sort({ salesCount: -1 }).limit(400).select('name slug images brandName category variants returnPolicyDays').lean();
  const taxBy = new Map((await Category.find().select('taxRateBp').lean()).map((c) => [String(c._id), c.taxRateBp ?? 1800]));
  const statuses = [['delivered', 0.55], ['shipped', 0.08], ['out_for_delivery', 0.03], ['processing', 0.06], ['confirmed', 0.08], ['packed', 0.03], ['cancelled', 0.07], ['returned', 0.03], ['refunded', 0.02], ['pending', 0.03], ['payment_failed', 0.02]];
  const pickStatus = () => { let r = rnd(); for (const [s, w] of statuses) { if ((r -= w) <= 0) return s; } return 'delivered'; };
  const flow = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered'];
  const docs = [];
  const payments = [];
  for (let i = 0; i < count; i += 1) {
    const customer = pick(customers);
    // eslint-disable-next-line no-await-in-loop
    const address = await Address.findOne({ user: customer._id }).lean();
    if (!address) continue;
    const createdAt = new Date(Date.now() - Math.floor(rnd() ** 1.3 * 90 * 86400000));
    const lines = [];
    const n = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k += 1) {
      const p = products[Math.floor(rnd() ** 2 * products.length)];
      const v = pick(p.variants);
      if (lines.some((l) => l.variantSku === v.sku)) continue;
      const quantity = 1 + (rnd() > 0.85 ? 1 : 0);
      const lineTotal = v.price * quantity;
      const taxRateBp = taxBy.get(String(p.category)) ?? 1800;
      lines.push({ product: p._id, name: p.name, slug: p.slug, image: v.image || p.images?.[0]?.url, brandName: p.brandName, category: p.category, variantSku: v.sku, size: v.size, color: v.color, quantity, unitPrice: v.price, compareAtPrice: v.compareAtPrice, lineTotal, discountShare: 0, taxRateBp, taxAmount: includedTax(lineTotal, taxRateBp), returnPolicyDays: p.returnPolicyDays });
    }
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
    const shipping = subtotal >= 49900 ? 0 : 4900;
    const status = pickStatus();
    const paymentMethod = rnd() > 0.3 ? 'online' : 'cod';
    const idx = flow.indexOf(status);
    const reached = idx >= 0 ? flow.slice(0, idx + 1) : (status === 'cancelled' ? ['pending', 'confirmed', 'cancelled'] : status === 'payment_failed' ? ['pending', 'payment_failed'] : [...flow, status === 'refunded' ? 'returned' : null, status].filter(Boolean));
    const history = reached.map((s, j) => ({ status: s, at: new Date(createdAt.getTime() + j * 26 * 3600000), actorType: j === 0 ? 'customer' : 'system', reason: j === 0 ? 'Order placed' : undefined }));
    const paid = paymentMethod === 'online' ? !['pending', 'payment_failed'].includes(status) : status === 'delivered' || status === 'returned' || status === 'refunded';
    const orderNumber = `SS${createdAt.toISOString().slice(2, 10).replace(/-/g, '')}D${String(i).padStart(5, '0')}`;
    const order = {
      orderNumber, user: customer._id, items: lines,
      shippingAddress: { fullName: address.fullName, phone: address.phone, line1: address.line1, city: address.city, state: address.state, postalCode: address.postalCode, country: 'IN' },
      shippingMethod: { id: 'standard', label: 'Standard Delivery', minDays: 4, maxDays: 7 },
      pricing: { subtotal, discount: 0, shipping, codFee: 0, tax: lines.reduce((s, l) => s + l.taxAmount, 0), total: subtotal + shipping, currency: 'INR' },
      paymentMethod,
      paymentStatus: status === 'refunded' ? 'refunded' : paid ? 'paid' : paymentMethod === 'cod' ? 'cod_pending' : status === 'payment_failed' ? 'failed' : 'pending',
      status, statusHistory: history, stockReserved: false,
      deliveredAt: reached.includes('delivered') ? history.find((h) => h.status === 'delivered').at : undefined,
      tracking: ['shipped', 'out_for_delivery', 'delivered', 'returned', 'refunded'].includes(status) ? { carrier: pick(['Delhivery', 'BlueDart', 'Ekart']), trackingNumber: `TRK${Math.floor(rnd() * 1e9)}`, estimatedDelivery: new Date(createdAt.getTime() + 6 * 86400000) } : { estimatedDelivery: new Date(createdAt.getTime() + 6 * 86400000) },
      notes: 'seed-demo', createdAt, updatedAt: history[history.length - 1].at,
    };
    docs.push(order);
    if (paymentMethod === 'online' && status !== 'pending') payments.push({ orderNumber, status: status === 'payment_failed' ? 'failed' : status === 'refunded' ? 'refunded' : 'captured', amount: order.pricing.total, createdAt });
  }
  const inserted = await Order.insertMany(docs);
  const byNumber = new Map(inserted.map((o) => [o.orderNumber, o]));
  const payDocs = payments.map((p, i) => ({ order: byNumber.get(p.orderNumber)._id, user: byNumber.get(p.orderNumber).user, provider: 'test', providerOrderId: `order_seed_${i}_${p.orderNumber}`, providerPaymentId: p.status !== 'failed' ? `pay_seed_${i}_${p.orderNumber}` : undefined, amount: p.amount, status: p.status, verifiedVia: p.status !== 'failed' ? 'signature' : null, refundedAmount: p.status === 'refunded' ? p.amount : 0, createdAt: p.createdAt }));
  const insertedPayments = await Payment.insertMany(payDocs);
  await Order.bulkWrite(insertedPayments.map((p) => ({ updateOne: { filter: { _id: p.order }, update: { payment: p._id } } })));
  // Customer stats derived from these orders.
  const stats = await Order.aggregate([{ $match: { notes: 'seed-demo', paymentStatus: { $in: ['paid', 'cod_pending'] }, status: { $nin: ['cancelled', 'payment_failed'] } } }, { $group: { _id: '$user', n: { $sum: 1 }, total: { $sum: '$pricing.total' } } }]);
  await User.bulkWrite(stats.map((s) => ({ updateOne: { filter: { _id: s._id }, update: { $inc: { orderCount: s.n, totalSpent: s.total } } } })));
  return { orders: inserted.length, payments: insertedPayments.length };
}

module.exports = seedOrders;
require('./seedUtils').cli('orders', seedOrders, module);
