'use strict';
const cartService = require('../services/cartService');
const wishlistService = require('../services/wishlistService');
const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');
const reviewService = require('../services/reviewService');
const analyticsService = require('../services/analyticsService');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/apiResponse');

const owner = (req) => ({ userId: req.user?.id, guestId: req.user ? null : req.guestId });
const strip = (view) => { const { _pricedLines, ...rest } = view; return rest; };
const guestToken = (req) => req.headers['x-order-token'] || req.body?.guestToken || req.query.token;

module.exports = {
  // ---- cart ----
  async getCart(req, res) { ok(res, strip(await cartService.getView(owner(req), { shippingMethod: req.query.shippingMethod }))); },
  async addToCart(req, res) {
    const view = await cartService.addItem(owner(req), req.body);
    analyticsService.track({ event: 'add_to_cart', productId: req.body.productId, sessionId: req.headers['x-session-id'], platform: req.headers['x-client'] === 'mobile' ? 'mobile' : 'web' }, req.user?.id).catch(() => {});
    ok(res, strip(view), 'Added to cart');
  },
  async updateCartItem(req, res) { ok(res, strip(await cartService.updateItem(owner(req), req.params.itemId, req.body)), 'Cart updated'); },
  async removeCartItem(req, res) { ok(res, strip(await cartService.removeItem(owner(req), req.params.itemId)), 'Item removed'); },
  async clearCart(req, res) { ok(res, strip(await cartService.clear(owner(req))), 'Cart cleared'); },
  async applyCoupon(req, res) { ok(res, strip(await cartService.applyCoupon(owner(req), req.body.code)), 'Coupon applied'); },
  async removeCoupon(req, res) { ok(res, strip(await cartService.removeCoupon(owner(req))), 'Coupon removed'); },

  // ---- wishlist ----
  async getWishlist(req, res) { ok(res, await wishlistService.get(req.user.id)); },
  async addWishlist(req, res) { ok(res, await wishlistService.add(req.user.id, req.params.productId), 'Saved to wishlist'); },
  async removeWishlist(req, res) { ok(res, await wishlistService.remove(req.user.id, req.params.productId), 'Removed from wishlist'); },
  async moveWishlistToCart(req, res) { ok(res, await wishlistService.moveToCart(req.user.id, req.params.productId, req.body?.variantSku), 'Moved to cart'); },

  // ---- checkout & orders ----
  async validateCheckout(req, res) {
    const { _pricedLines, ...r } = await orderService.validateCheckout(owner(req), req.body);
    analyticsService.track({ event: 'checkout_started', sessionId: req.headers['x-session-id'] }, req.user?.id).catch(() => {});
    ok(res, r);
  },
  async createOrder(req, res) {
    const idempotencyKey = req.headers['idempotency-key'];
    if (idempotencyKey && !/^[\w-]{8,64}$/.test(idempotencyKey)) throw ApiError.badRequest('Invalid Idempotency-Key');
    const { order, guestToken: token, duplicate } = await orderService.createOrder(owner(req), { ...req.body, idempotencyKey });
    const data = { order: orderService.strip(order), guestToken: token };
    if (duplicate) return ok(res, data, 'Order already created');
    return created(res, data, 'Order placed');
  },
  async listOrders(req, res) {
    const r = await orderService.listForUser(req.user.id, req.query);
    ok(res, r.items, 'Orders', { pagination: r.pagination });
  },
  async getOrder(req, res) { ok(res, await orderService.getForRequester({ userId: req.user?.id }, req.params.orderId, guestToken(req))); },
  async tracking(req, res) { ok(res, await orderService.tracking({ userId: req.user?.id }, req.params.orderId, guestToken(req))); },
  async cancelOrder(req, res) { ok(res, await orderService.cancelByCustomer({ userId: req.user?.id }, req.params.orderId, req.body.reason, guestToken(req)), 'Order cancelled'); },
  async requestReturn(req, res) { created(res, await orderService.requestReturn({ userId: req.user.id }, req.params.orderId, req.body), 'Return requested'); },
  async myReturns(req, res) { ok(res, await orderService.listReturnsForUser(req.user.id)); },
  async myRefunds(req, res) { ok(res, await orderService.listRefundsForUser(req.user.id)); },
  async invoice(req, res) {
    const html = await orderService.invoiceHtml(req.params.orderId, { userId: req.user.id, isStaff: false });
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'").type('html').send(html);
  },

  // ---- payments ----
  async createPayment(req, res) { ok(res, await paymentService.createPaymentOrder({ userId: req.user?.id }, req.body.orderId, guestToken(req)), 'Payment order created'); },
  async verifyPayment(req, res) {
    const r = await paymentService.verify({ userId: req.user?.id }, req.body, guestToken(req));
    analyticsService.track({ event: 'purchase_completed', sessionId: req.headers['x-session-id'], properties: { orderNumber: r.orderNumber } }, req.user?.id).catch(() => {});
    ok(res, r, 'Payment verified');
  },
  async paymentFailure(req, res) { ok(res, await paymentService.reportFailure({ userId: req.user?.id }, req.body, guestToken(req)), 'Payment failure recorded'); },
  async testGatewayAuthorize(req, res) { ok(res, await paymentService.testGatewayAuthorize({ userId: req.user?.id }, req.body, guestToken(req))); },
  async webhook(req, res) {
    const provider = req.params.provider || 'razorpay';
    if (!['razorpay', 'test'].includes(provider)) throw ApiError.notFound();
    const r = await paymentService.handleWebhook(provider, req.body, req.headers);
    ok(res, r, r.duplicate ? 'Duplicate event ignored' : 'Webhook processed');
  },

  // ---- reviews ----
  async createReview(req, res) { created(res, await reviewService.create(req.user, req.body), 'Review submitted for moderation'); },
  async updateReview(req, res) { ok(res, await reviewService.update(req.user, req.params.id, req.body), 'Review updated'); },
  async deleteReview(req, res) { await reviewService.remove(req.user, req.params.id); ok(res, null, 'Review deleted'); },
  async helpful(req, res) { ok(res, await reviewService.voteHelpful(req.user, req.params.id), 'Thanks for your feedback'); },
  async reportReview(req, res) { await reviewService.report(req.user, req.params.id, req.body.reason); ok(res, null, 'Review reported'); },
  async myReviews(req, res) { ok(res, await reviewService.myReviews(req.user.id)); },
};
