'use strict';
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('expect');
const crypto = require('crypto');
const { setup, teardown, api, registerCustomer, staffToken, auth, ADDRESS, stockedProduct } = require('./helpers');
const Product = require('../src/models/Product');
const Order = require('../src/models/Order');
const { hmacSha256 } = require('../src/utils/crypto');

beforeAll(setup);
afterAll(teardown);

const guest = () => `guest-${crypto.randomUUID()}`;
const stockOf = async (pid, sku) => (await Product.findById(pid).lean()).variants.find((v) => v.sku === sku).stock;

describe('Cart', () => {
  test('guest cart: add, update, totals computed server-side, then merged on login', async () => {
    const gid = guest();
    const { product, variant } = await stockedProduct({ price: { $gte: 60000 } });
    const add = await api().post('/api/v1/cart/items').set('X-Guest-Id', gid).send({ productId: String(product._id), variantSku: variant.sku, quantity: 2, price: 1 });
    expect(add.status).toBe(200);
    expect(add.body.data.totals.subtotal).toBe(variant.price * 2); // client "price" is ignored
    expect(add.body.data.totals.tax).toBeGreaterThan(0);
    const itemId = add.body.data.items[0]._id;
    const upd = await api().patch(`/api/v1/cart/items/${itemId}`).set('X-Guest-Id', gid).send({ quantity: 1 });
    expect(upd.body.data.totals.itemCount).toBe(1);

    const { email } = await registerCustomer('merge');
    const login = await api().post('/api/v1/auth/login').set('X-Guest-Id', gid).send({ email, password: 'Passw0rd!x', client: 'mobile' });
    const cart = await api().get('/api/v1/cart').set(auth(login.body.data.accessToken));
    expect(cart.body.data.items.map((i) => i.variantSku)).toContain(variant.sku);
  });

  test('cannot add more than available stock; variant required for multi-variant products', async () => {
    const gid = guest();
    const { product, variant } = await stockedProduct();
    const res = await api().post('/api/v1/cart/items').set('X-Guest-Id', gid).send({ productId: String(product._id), variantSku: variant.sku, quantity: 10 });
    if (variant.stock < 10) expect(res.status).toBe(409);
    const multi = await Product.findOne({ 'variants.1': { $exists: true }, status: 'active' }).lean();
    const noVariant = await api().post('/api/v1/cart/items').set('X-Guest-Id', gid).send({ productId: String(multi._id) });
    expect(noVariant.status).toBe(400);
    expect(noVariant.body.errors.requiresVariant).toBe(true);
  });
});

describe('Coupons (validated on the backend)', () => {
  test('first-order, expired, min-amount and category rules', async () => {
    const { token } = await registerCustomer('coupon');
    const { product, variant } = await stockedProduct({ price: { $gte: 50000, $lte: 120000 } });
    await api().post('/api/v1/cart/items').set(auth(token)).send({ productId: String(product._id), variantSku: variant.sku, quantity: 1 }).expect(200);
    const welcome = await api().post('/api/v1/cart/apply-coupon').set(auth(token)).send({ code: 'welcome10' });
    expect(welcome.status).toBe(200);
    expect(welcome.body.data.totals.discount).toBe(Math.min(30000, Math.floor(variant.price * 0.1)));
    await api().post('/api/v1/cart/apply-coupon').set(auth(token)).send({ code: 'EXPIRED20' }).expect(400);
    const flat = await api().post('/api/v1/cart/apply-coupon').set(auth(token)).send({ code: 'FLAT200' });
    if (variant.price < 149900) expect(flat.body.message).toMatch(/Add items worth/);
    await api().post('/api/v1/cart/apply-coupon').set('X-Guest-Id', guest()).send({ code: 'WELCOME10' }).expect(400);
  });
});

async function placeOrder(token, paymentMethod, extra = {}) {
  const { product, variant } = await stockedProduct(extra.filter || {});
  await api().delete('/api/v1/cart').set(auth(token));
  await api().post('/api/v1/cart/items').set(auth(token)).send({ productId: String(product._id), variantSku: variant.sku, quantity: 1 }).expect(200);
  const before = await stockOf(product._id, variant.sku);
  const key = `idem-${crypto.randomUUID()}`;
  const res = await api().post('/api/v1/orders').set(auth(token)).set('Idempotency-Key', key).send({ address: ADDRESS, shippingMethod: 'standard', paymentMethod });
  return { res, product, variant, before, key };
}

describe('Checkout, orders & payments', () => {
  test('checkout validation returns server totals and options', async () => {
    const { token } = await registerCustomer('validate');
    const { product, variant } = await stockedProduct();
    await api().post('/api/v1/cart/items').set(auth(token)).send({ productId: String(product._id), variantSku: variant.sku }).expect(200);
    const v = await api().post('/api/v1/checkout/validate').set(auth(token)).send({ paymentMethod: 'cod', postalCode: '560001' });
    expect(v.body.data.valid).toBe(true);
    expect(v.body.data.cart.totals.total).toBe(v.body.data.cart.totals.subtotal + v.body.data.cart.totals.shipping);
    expect(v.body.data.shippingMethods[0].estimate.serviceable).toBe(true);
  });

  test('COD order reserves stock, is idempotent and visible only to its owner', async () => {
    const { token } = await registerCustomer('cod');
    const { res, product, variant, before, key } = await placeOrder(token, 'cod');
    expect(res.status).toBe(201);
    const { order } = res.body.data;
    expect(order.status).toBe('confirmed');
    expect(order.paymentStatus).toBe('cod_pending');
    expect(await stockOf(product._id, variant.sku)).toBe(before - 1);
    // same Idempotency-Key returns the same order without a second reservation
    await api().post('/api/v1/cart/items').set(auth(token)).send({ productId: String(product._id), variantSku: variant.sku }).expect(200);
    const again = await api().post('/api/v1/orders').set(auth(token)).set('Idempotency-Key', key).send({ address: ADDRESS, paymentMethod: 'cod' });
    expect(again.status).toBe(200);
    expect(again.body.data.order.orderNumber).toBe(order.orderNumber);
    expect(await stockOf(product._id, variant.sku)).toBe(before - 1);
    // ownership
    const other = await registerCustomer('intruder');
    await api().get(`/api/v1/orders/${order._id}`).set(auth(other.token)).expect(404);
    const track = await api().get(`/api/v1/orders/${order._id}/tracking`).set(auth(token));
    expect(track.body.data.steps.find((s) => s.status === 'confirmed').completed).toBe(true);
    // cancel releases stock
    await api().post(`/api/v1/orders/${order._id}/cancel`).set(auth(token)).send({ reason: 'changed mind' }).expect(200);
    expect(await stockOf(product._id, variant.sku)).toBe(before);
  });

  test('online payment: order stays pending until the signature is verified server-side', async () => {
    const { token } = await registerCustomer('online');
    const { res } = await placeOrder(token, 'online');
    const { order } = res.body.data;
    expect(order.status).toBe('pending');
    const po = await api().post('/api/v1/payments/create-order').set(auth(token)).send({ orderId: order._id });
    expect(po.body.data.amount).toBe(order.pricing.total);
    // forged success signature is rejected and order stays unpaid
    await api().post('/api/v1/payments/verify').set(auth(token)).send({ providerOrderId: po.body.data.providerOrderId, providerPaymentId: 'pay_fake_123', signature: 'f'.repeat(64) }).expect(400);
    expect((await Order.findById(order._id)).paymentStatus).toBe('pending');
    const authz = await api().post('/api/v1/payments/test-gateway/authorize').set(auth(token)).send({ providerOrderId: po.body.data.providerOrderId, outcome: 'success' });
    const ver = await api().post('/api/v1/payments/verify').set(auth(token)).send({ providerOrderId: authz.body.data.providerOrderId, providerPaymentId: authz.body.data.providerPaymentId, signature: authz.body.data.signature });
    expect(ver.status).toBe(200);
    expect(ver.body.data.orderStatus).toBe('confirmed');
    const saved = await Order.findById(order._id);
    expect(saved.paymentStatus).toBe('paid');
  });

  test('failed payment marks payment_failed; signed webhook is idempotent', async () => {
    const { token } = await registerCustomer('webhook');
    const { res } = await placeOrder(token, 'online');
    const { order } = res.body.data;
    const po = await api().post('/api/v1/payments/create-order').set(auth(token)).send({ orderId: order._id });
    await api().post('/api/v1/payments/test-gateway/authorize').set(auth(token)).send({ providerOrderId: po.body.data.providerOrderId, outcome: 'failure' });
    expect((await Order.findById(order._id)).status).toBe('payment_failed');
    // retry: capture via signed webhook, delivered twice
    const po2 = await api().post('/api/v1/payments/create-order').set(auth(token)).send({ orderId: order._id });
    const body = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, event: 'payment.captured', payload: { orderId: po2.body.data.providerOrderId, paymentId: `pay_wh_${Date.now()}` } });
    const sig = hmacSha256('test-gateway-secret', body);
    await api().post('/api/v1/payments/webhook/test').set('Content-Type', 'application/json').set('X-Webhook-Signature', 'bad').send(body).expect(401);
    const w1 = await api().post('/api/v1/payments/webhook/test').set('Content-Type', 'application/json').set('X-Webhook-Signature', sig).send(body);
    expect(w1.body.data.processed).toBe(true);
    const w2 = await api().post('/api/v1/payments/webhook/test').set('Content-Type', 'application/json').set('X-Webhook-Signature', sig).send(body);
    expect(w2.body.data.duplicate).toBe(true);
    const saved = await Order.findById(order._id);
    expect(saved.paymentStatus).toBe('paid');
    expect(saved.status).toBe('confirmed');
  });

  test('order lifecycle with returns and refund through the payment integration', async () => {
    const { token } = await registerCustomer('returns');
    const { res, product, variant } = await placeOrder(token, 'online');
    const { order } = res.body.data;
    const po = await api().post('/api/v1/payments/create-order').set(auth(token)).send({ orderId: order._id });
    const a = await api().post('/api/v1/payments/test-gateway/authorize').set(auth(token)).send({ providerOrderId: po.body.data.providerOrderId, outcome: 'success' });
    await api().post('/api/v1/payments/verify').set(auth(token)).send({ providerOrderId: a.body.data.providerOrderId, providerPaymentId: a.body.data.providerPaymentId, signature: a.body.data.signature }).expect(200);

    const admin = await staffToken('orders@shopsphere.local', 'Staff@12345');
    // invalid transition rejected
    await api().patch(`/api/v1/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: 'delivered' }).expect(400);
    for (const status of ['processing', 'packed']) await api().patch(`/api/v1/admin/orders/${order._id}/status`).set(auth(admin)).send({ status }).expect(200); // eslint-disable-line no-await-in-loop
    await api().post(`/api/v1/admin/orders/${order._id}/tracking`).set(auth(admin)).send({ carrier: 'Delhivery', trackingNumber: 'DLV123456', markShipped: true }).expect(200);
    await api().patch(`/api/v1/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: 'delivered' }).expect(200);
    const stockBeforeReturn = await stockOf(product._id, variant.sku);

    const rr = await api().post(`/api/v1/orders/${order._id}/return`).set(auth(token)).send({ reason: 'size_issue' });
    expect(rr.status).toBe(201);
    const decide = await api().post(`/api/v1/admin/returns/${rr.body.data._id}/decision`).set(auth(admin)).send({ decision: 'approve' });
    expect(decide.status).toBe(200);
    expect(await stockOf(product._id, variant.sku)).toBe(stockBeforeReturn + 1);
    const final = await Order.findById(order._id);
    expect(final.status).toBe('refunded');
    expect(final.paymentStatus).toBe('refunded');
    expect(final.statusHistory.map((h) => h.status)).toEqual(expect.arrayContaining(['shipped', 'delivered', 'return_requested', 'returned', 'refund_initiated', 'refunded']));
    const refunds = await api().get('/api/v1/orders/refunds').set(auth(token));
    expect(refunds.body.data[0].status).toBe('processed');
  });

  test('admin dashboard statistics come from the database', async () => {
    const analyst = await staffToken('analyst@shopsphere.local', 'Staff@12345');
    const d = await api().get('/api/v1/admin/dashboard?range=90d').set(auth(analyst));
    const total = await Order.countDocuments({ createdAt: { $gte: new Date(d.body.data.range.from) } });
    expect(d.body.data.kpis.totalOrders).toBe(total);
    expect(d.body.data.kpis.totalProducts).toBeGreaterThanOrEqual(1000);
    expect(d.body.data.revenueByDate.length).toBeGreaterThanOrEqual(89);
  });
});

describe('Reviews', () => {
  test('verified purchase only for delivered buyers; reviews are moderated', async () => {
    const { token } = await registerCustomer('reviewer');
    const { product } = await stockedProduct();
    const r = await api().post('/api/v1/reviews').set(auth(token)).send({ productId: String(product._id), rating: 5, body: 'Great product indeed' });
    expect(r.status).toBe(201);
    expect(r.body.data.isVerifiedPurchase).toBe(false);
    expect(r.body.data.status).toBe('pending');
    const mod = await staffToken('products@shopsphere.local', 'Staff@12345');
    await api().patch(`/api/v1/admin/reviews/${r.body.data._id}`).set(auth(mod)).send({ status: 'approved' }).expect(200);
    const list = await api().get(`/api/v1/products/${product._id}/reviews`);
    expect(list.body.data.items.some((x) => x._id === r.body.data._id)).toBe(true);
  });
});
