'use strict';
const userService = require('../services/userService');
const notificationService = require('../services/notificationService');
const productService = require('../services/productService');
const contentService = require('../services/contentService');
const analyticsService = require('../services/analyticsService');
const couponService = require('../services/couponService');
const supportService = require('../services/supportService');
const { uploadFile } = require('../integrations/storage');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/apiResponse');

module.exports = {
  async updateProfile(req, res) { ok(res, await userService.updateProfile(req.user.id, req.body), 'Profile updated'); },
  async updatePreferences(req, res) { ok(res, await userService.updatePreferences(req.user.id, req.body), 'Preferences saved'); },
  async addPushToken(req, res) { await userService.registerPushToken(req.user.id, req.body); ok(res, null, 'Push token registered'); },
  async removePushToken(req, res) { await userService.removePushToken(req.user.id, req.body.token); ok(res, null, 'Push token removed'); },
  async listAddresses(req, res) { ok(res, await userService.listAddresses(req.user.id)); },
  async createAddress(req, res) { created(res, await userService.createAddress(req.user.id, req.body), 'Address saved'); },
  async updateAddress(req, res) { ok(res, await userService.updateAddress(req.user.id, req.params.id, req.body), 'Address updated'); },
  async deleteAddress(req, res) { await userService.deleteAddress(req.user.id, req.params.id); ok(res, null, 'Address deleted'); },
  async notifications(req, res) {
    const r = await notificationService.list(req.user.id, { page: Number(req.query.page) || 1, limit: Number(req.query.limit) || 20, unread: req.query.unread === 'true' });
    ok(res, r.items, 'Notifications', { pagination: r.pagination, meta: { unreadCount: r.unreadCount } });
  },
  async readNotification(req, res) { await notificationService.markRead(req.user.id, req.params.id); ok(res, null, 'Marked as read'); },
  async readAllNotifications(req, res) { await notificationService.markAllRead(req.user.id); ok(res, null, 'All marked as read'); },
  async recentlyViewed(req, res) { ok(res, await productService.getRecentlyViewed(req.user.id, Number(req.query.limit) || 12)); },
  async clearRecentlyViewed(req, res) { await productService.clearRecentlyViewed(req.user.id); ok(res, null, 'Cleared'); },
  async uploadReviewImages(req, res) {
    if (!req.files?.length) throw ApiError.badRequest('No images uploaded');
    const uploaded = await Promise.all(req.files.map((f) => uploadFile(f, 'reviews')));
    created(res, uploaded.map((u) => ({ url: u.url })), 'Uploaded');
  },
  async uploadSupportAttachment(req, res) {
    if (!req.files?.length) throw ApiError.badRequest('No files uploaded');
    const uploaded = await Promise.all(req.files.map((f) => uploadFile(f, 'support')));
    created(res, uploaded.map((u) => ({ url: u.url, name: u.originalName, mimeType: u.mimeType, size: u.size })), 'Uploaded');
  },

  // ---- public content ----
  async home(_req, res) { ok(res, await contentService.getHome()); },
  async settings(_req, res) { ok(res, await contentService.getSettings()); },
  async page(req, res) { ok(res, await contentService.getPage(req.params.slug)); },
  async coupons(_req, res) { ok(res, await couponService.listPublic()); },
  async subscribe(req, res) { ok(res, await contentService.subscribe(req.body.email, req.body.source), 'Subscribed'); },
  async unsubscribe(req, res) { await contentService.unsubscribe(req.body.email); ok(res, null, 'Unsubscribed'); },
  async track(req, res) {
    await analyticsService.track({ ...req.body, platform: req.body.platform || 'web' }, req.user?.id);
    res.status(204).end();
  },

  // ---- customer support chat ----
  async startSupport(req, res) { created(res, await supportService.startConversation(req.user, req.body), 'Conversation started'); },
  async mySupport(req, res) { ok(res, await supportService.listMine(req.user.id)); },
  async supportMessages(req, res) { ok(res, await supportService.getMessages(req.user, req.params.id, req.query)); },
  async sendSupportMessage(req, res) { created(res, await supportService.sendMessage(req.user, req.params.id, { ...req.body, isInternal: false }), 'Sent'); },
  async readSupport(req, res) { ok(res, await supportService.markRead(req.user, req.params.id)); },
};
