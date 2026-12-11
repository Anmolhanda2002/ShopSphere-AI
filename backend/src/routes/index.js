'use strict';
const express = require('express');
const a = require('../utils/asyncHandler');
const validate = require('../middlewares/validate');
const { authenticate, optionalAuth } = require('../middlewares/auth');
const { authLimiter, sensitiveLimiter, aiLimiter, voiceLimiter, webhookLimiter } = require('../middlewares/rateLimiters');
const { imageUpload, audioUpload, attachmentUpload, verifyFileSignatures } = require('../middlewares/upload');
const v = require('../validators');
const auth = require('../controllers/authController');
const catalog = require('../controllers/catalogController');
const shop = require('../controllers/shopController');
const account = require('../controllers/accountController');
const ai = require('../controllers/aiController');

const r = express.Router();
const { z } = v;

// ---------- auth ----------
r.post('/auth/register', authLimiter, validate({ body: v.auth.register }), a(auth.register));
r.post('/auth/login', authLimiter, validate({ body: v.auth.login }), a(auth.login));
r.post('/auth/admin/login', authLimiter, validate({ body: v.auth.login }), a(auth.adminLogin));
r.post('/auth/refresh', validate({ body: v.auth.refresh }), a(auth.refresh));
r.post('/auth/logout', validate({ body: v.auth.refresh }), a(auth.logout));
r.post('/auth/forgot-password', sensitiveLimiter, validate({ body: v.auth.forgot }), a(auth.forgotPassword));
r.post('/auth/reset-password', sensitiveLimiter, validate({ body: v.auth.reset }), a(auth.resetPassword));
r.post('/auth/verify-email', validate({ body: v.auth.verify }), a(auth.verifyEmail));
r.post('/auth/resend-verification', sensitiveLimiter, authenticate, a(auth.resendVerification));
r.get('/auth/me', authenticate, a(auth.me));
r.post('/auth/change-password', authenticate, validate({ body: v.auth.changePassword }), a(auth.changePassword));

// ---------- catalog ----------
r.get('/products', optionalAuth, validate({ query: v.productListQuery }), a(catalog.listProducts));
r.get('/products/search', optionalAuth, validate({ query: v.productListQuery }), a(catalog.search));
r.get('/products/suggest', optionalAuth, validate({ query: z.object({ q: z.string().max(100).optional() }) }), a(catalog.suggest));
r.get('/products/featured', a(catalog.featured));
r.get('/products/trending', a(catalog.trending));
r.get('/products/bestsellers', a(catalog.bestsellers));
r.get('/products/new-arrivals', a(catalog.newArrivals));
r.get('/products/recommendations', optionalAuth, a(catalog.recommendations));
r.get('/products/by-ids', validate({ query: z.object({ ids: z.string().max(1300) }) }), a(catalog.byIds));
r.get('/products/:id/related', validate({ params: v.idParam }), a(catalog.related));
r.get('/products/:id/bought-together', validate({ params: v.idParam }), a(catalog.boughtTogether));
r.get('/products/:id/reviews', validate({ params: v.idParam, query: v.review.list }), a(catalog.reviews));
r.get('/products/:slug', optionalAuth, validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,220}$/) }) }), a(catalog.bySlug));
r.get('/shipping/estimate', validate({ query: v.misc.shippingEstimate }), a(catalog.shippingEstimate));
r.get('/categories', a(catalog.categoryTree));
r.get('/categories/:id/filters', validate({ params: z.object({ id: z.string().regex(/^[a-z0-9-]{1,80}$/) }) }), a(catalog.categoryFilters));
r.get('/categories/:slug', validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) }) }), a(catalog.categoryBySlug));
r.get('/brands', a(catalog.brands));
r.get('/brands/:slug', validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) }) }), a(catalog.brandBySlug));

// ---------- cart (users and guests) ----------
r.get('/cart', optionalAuth, a(shop.getCart));
r.post('/cart/items', optionalAuth, validate({ body: v.cart.add }), a(shop.addToCart));
r.patch('/cart/items/:itemId', optionalAuth, validate({ params: v.cart.itemParam, body: v.cart.update }), a(shop.updateCartItem));
r.delete('/cart/items/:itemId', optionalAuth, validate({ params: v.cart.itemParam }), a(shop.removeCartItem));
r.delete('/cart', optionalAuth, a(shop.clearCart));
r.post('/cart/apply-coupon', optionalAuth, validate({ body: v.cart.coupon }), a(shop.applyCoupon));
r.delete('/cart/remove-coupon', optionalAuth, a(shop.removeCoupon));

// ---------- wishlist ----------
r.get('/wishlist', authenticate, a(shop.getWishlist));
r.post('/wishlist/:productId', authenticate, validate({ params: z.object({ productId: v.objectId }) }), a(shop.addWishlist));
r.delete('/wishlist/:productId', authenticate, validate({ params: z.object({ productId: v.objectId }) }), a(shop.removeWishlist));
r.post('/wishlist/:productId/move-to-cart', authenticate, validate({ params: z.object({ productId: v.objectId }), body: z.object({ variantSku: z.string().max(60).optional() }) }), a(shop.moveWishlistToCart));

// ---------- checkout & orders ----------
const orderParam = z.object({ orderId: z.string().regex(/^[A-Za-z0-9]{6,30}$/) });
r.post('/checkout/validate', optionalAuth, validate({ body: v.checkout.validate }), a(shop.validateCheckout));
r.post('/orders', optionalAuth, validate({ body: v.checkout.createOrder }), a(shop.createOrder));
r.get('/orders', authenticate, validate({ query: z.object({ page: v.page, limit: v.limit, status: z.string().max(30).optional() }) }), a(shop.listOrders));
r.get('/orders/returns', authenticate, a(shop.myReturns));
r.get('/orders/refunds', authenticate, a(shop.myRefunds));
r.get('/orders/:orderId', optionalAuth, validate({ params: orderParam }), a(shop.getOrder));
r.get('/orders/:orderId/tracking', optionalAuth, validate({ params: orderParam }), a(shop.tracking));
r.get('/orders/:orderId/invoice', authenticate, validate({ params: orderParam }), a(shop.invoice));
r.post('/orders/:orderId/cancel', optionalAuth, validate({ params: orderParam, body: v.checkout.cancel }), a(shop.cancelOrder));
r.post('/orders/:orderId/return', authenticate, validate({ params: orderParam, body: v.checkout.returnReq }), a(shop.requestReturn));

// ---------- payments ----------
r.post('/payments/create-order', optionalAuth, validate({ body: v.payment.createOrder }), a(shop.createPayment));
r.post('/payments/verify', optionalAuth, validate({ body: v.payment.verify }), a(shop.verifyPayment));
r.post('/payments/failure', optionalAuth, validate({ body: v.payment.failure }), a(shop.paymentFailure));
r.post('/payments/test-gateway/authorize', optionalAuth, validate({ body: v.payment.testAuthorize }), a(shop.testGatewayAuthorize));
// Webhooks receive the raw body (signature verification) — see app.js for the raw parser.
r.post('/payments/webhook', webhookLimiter, a(shop.webhook));
r.post('/payments/webhook/:provider', webhookLimiter, a(shop.webhook));

// ---------- reviews ----------
r.post('/reviews', authenticate, validate({ body: v.review.create }), a(shop.createReview));
r.get('/reviews/mine', authenticate, a(shop.myReviews));
r.patch('/reviews/:id', authenticate, validate({ params: v.idParam, body: v.review.update }), a(shop.updateReview));
r.delete('/reviews/:id', authenticate, validate({ params: v.idParam }), a(shop.deleteReview));
r.post('/reviews/:id/helpful', authenticate, validate({ params: v.idParam }), a(shop.helpful));
r.post('/reviews/:id/report', authenticate, validate({ params: v.idParam, body: v.review.report }), a(shop.reportReview));
r.post('/uploads/review-images', authenticate, imageUpload.array('images', 5), verifyFileSignatures, a(account.uploadReviewImages));

// ---------- account ----------
r.patch('/users/me', authenticate, validate({ body: v.user.profile }), a(account.updateProfile));
r.put('/users/me/preferences', authenticate, validate({ body: v.user.preferences }), a(account.updatePreferences));
r.post('/users/me/push-tokens', authenticate, validate({ body: v.user.pushToken }), a(account.addPushToken));
r.delete('/users/me/push-tokens', authenticate, validate({ body: z.object({ token: z.string().max(300) }) }), a(account.removePushToken));
r.get('/users/me/addresses', authenticate, a(account.listAddresses));
r.post('/users/me/addresses', authenticate, validate({ body: v.user.address }), a(account.createAddress));
r.patch('/users/me/addresses/:id', authenticate, validate({ params: v.idParam, body: v.user.addressUpdate }), a(account.updateAddress));
r.delete('/users/me/addresses/:id', authenticate, validate({ params: v.idParam }), a(account.deleteAddress));
r.get('/users/me/recently-viewed', authenticate, a(account.recentlyViewed));
r.delete('/users/me/recently-viewed', authenticate, a(account.clearRecentlyViewed));
r.get('/notifications', authenticate, a(account.notifications));
r.post('/notifications/read-all', authenticate, a(account.readAllNotifications));
r.post('/notifications/:id/read', authenticate, validate({ params: v.idParam }), a(account.readNotification));

// ---------- content / CMS (public) ----------
r.get('/content/home', a(account.home));
r.get('/content/settings', a(account.settings));
r.get('/content/pages/:slug', validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-_]{2,60}$/) }) }), a(account.page));
r.get('/coupons', a(account.coupons));
r.post('/newsletter/subscribe', sensitiveLimiter, validate({ body: v.misc.newsletter }), a(account.subscribe));
r.post('/newsletter/unsubscribe', sensitiveLimiter, validate({ body: v.misc.newsletter }), a(account.unsubscribe));
r.post('/analytics/events', optionalAuth, validate({ body: v.misc.track }), a(account.track));

// ---------- support chat (customer side) ----------
r.post('/support/conversations', authenticate, validate({ body: v.support.start }), a(account.startSupport));
r.get('/support/conversations', authenticate, a(account.mySupport));
r.get('/support/conversations/:id/messages', authenticate, validate({ params: v.idParam }), a(account.supportMessages));
r.post('/support/conversations/:id/messages', authenticate, validate({ params: v.idParam, body: v.support.message }), a(account.sendSupportMessage));
r.post('/support/conversations/:id/read', authenticate, validate({ params: v.idParam }), a(account.readSupport));
r.post('/uploads/support-attachments', authenticate, attachmentUpload.array('files', 3), verifyFileSignatures, a(account.uploadSupportAttachment));

// ---------- AI assistant ----------
r.post('/ai/chat', aiLimiter, optionalAuth, validate({ body: v.ai.chat }), a(ai.chat));
r.post('/ai/chat/stream', aiLimiter, optionalAuth, validate({ body: v.ai.chat }), a(ai.chatStream));
r.get('/ai/conversations', optionalAuth, a(ai.conversations));
r.get('/ai/conversations/:id', optionalAuth, validate({ params: v.idParam }), a(ai.conversation));
r.delete('/ai/conversations/:id', optionalAuth, validate({ params: v.idParam }), a(ai.deleteConversation));
r.post('/ai/feedback', optionalAuth, validate({ body: v.ai.feedback }), a(ai.feedback));
r.get('/ai/health', a(ai.health));

// ---------- voice ----------
r.get('/voice/capabilities', a(ai.capabilities));
r.post('/voice/transcribe', voiceLimiter, optionalAuth, audioUpload.single('audio'), a(ai.transcribe));
r.post('/voice/interpret', voiceLimiter, optionalAuth, validate({ body: v.voice.interpret }), a(ai.interpret));
r.post('/voice/execute', voiceLimiter, optionalAuth, validate({ body: v.voice.execute }), a(ai.execute));

r.use('/admin', require('./admin'));

module.exports = r;
