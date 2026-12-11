'use strict';
const mongoose = require('mongoose');
const User = require('../models/User');
const Address = require('../models/Address');
const Order = require('../models/Order');
const Conversation = require('../models/Conversation');
const SupportTicket = require('../models/SupportTicket');
const ApiError = require('../utils/ApiError');
const tokenService = require('./tokenService');
const { buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/text');

async function updateProfile(userId, { name, phone, avatar }) {
  const user = await User.findByIdAndUpdate(userId, { ...(name && { name }), ...(phone !== undefined && { phone }), ...(avatar && { avatar }) }, { returnDocument: 'after', runValidators: true });
  return user.toSafeJSON();
}

async function updatePreferences(userId, prefs) {
  const set = {};
  for (const [k, v] of Object.entries(prefs.notifications || {})) set[`preferences.notifications.${k}`] = v;
  if (prefs.marketing !== undefined) set['preferences.marketing'] = prefs.marketing;
  if (prefs.personalization !== undefined) set['preferences.personalization'] = prefs.personalization;
  const user = await User.findByIdAndUpdate(userId, { $set: set }, { returnDocument: 'after' });
  return user.preferences;
}

async function registerPushToken(userId, { token, platform }) {
  await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token } } });
  await User.updateOne({ _id: userId }, { $push: { pushTokens: { $each: [{ token, platform }], $slice: -5 } } });
}
async function removePushToken(userId, token) {
  await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token } } });
}

// ---- address book ----
const listAddresses = (userId) => Address.find({ user: userId }).sort({ isDefault: -1, updatedAt: -1 }).lean();

async function createAddress(userId, data) {
  const count = await Address.countDocuments({ user: userId });
  if (count >= 20) throw ApiError.badRequest('You can save up to 20 addresses');
  const isDefault = data.isDefault || count === 0;
  if (isDefault) await Address.updateMany({ user: userId }, { isDefault: false });
  return Address.create({ ...data, user: userId, isDefault });
}

async function updateAddress(userId, id, data) {
  const a = await Address.findOne({ _id: id, user: userId });
  if (!a) throw ApiError.notFound('Address not found');
  if (data.isDefault) await Address.updateMany({ user: userId, _id: { $ne: id } }, { isDefault: false });
  Object.assign(a, data);
  await a.save();
  return a;
}

async function deleteAddress(userId, id) {
  const a = await Address.findOneAndDelete({ _id: id, user: userId });
  if (!a) throw ApiError.notFound('Address not found');
  if (a.isDefault) {
    const next = await Address.findOne({ user: userId }).sort({ updatedAt: -1 });
    if (next) { next.isDefault = true; await next.save(); }
  }
}

// ---- admin customer management ----
async function adminListCustomers({ q, status, page = 1, limit = 25, sort = 'newest' }) {
  const filter = { role: 'customer' };
  if (status) filter.status = status;
  if (q) { const re = new RegExp(escapeRegex(q), 'i'); filter.$or = [{ name: re }, { email: re }, { phone: re }]; }
  const sortMap = { newest: { createdAt: -1 }, spend: { totalSpent: -1 }, orders: { orderCount: -1 }, name: { name: 1 } };
  const [items, total] = await Promise.all([
    User.find(filter).select('name email phone status createdAt lastLoginAt totalSpent orderCount emailVerified').sort(sortMap[sort] || sortMap.newest).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function adminGetCustomer(id) {
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid id');
  const user = await User.findOne({ _id: id }).select('name email phone status role createdAt lastLoginAt totalSpent orderCount emailVerified preferences staffNotes').populate('staffNotes.by', 'name').lean();
  if (!user) throw ApiError.notFound('Customer not found');
  const [orders, addresses, conversations, tickets, spend] = await Promise.all([
    Order.find({ user: id }).select('orderNumber status paymentStatus pricing.total createdAt').sort({ createdAt: -1 }).limit(50).lean(),
    Address.find({ user: id }).select('label city state postalCode').lean(), // full addresses are not needed for support
    Conversation.find({ customer: id }).select('subject status priority lastMessageAt').sort({ lastMessageAt: -1 }).limit(20).lean(),
    SupportTicket.find({ user: id }).select('ticketNumber subject status priority createdAt').sort({ createdAt: -1 }).limit(20).lean(),
    Order.aggregate([{ $match: { user: new mongoose.Types.ObjectId(id), paymentStatus: { $in: ['paid', 'partially_refunded'] } } }, { $group: { _id: null, total: { $sum: '$pricing.total' }, n: { $sum: 1 } } }]),
  ]);
  return { ...user, orders, addresses, conversations, tickets, lifetimePaid: spend[0]?.total || 0, paidOrders: spend[0]?.n || 0 };
}

async function adminSetStatus(id, status) {
  const user = await User.findOneAndUpdate({ _id: id, role: 'customer' }, { status }, { returnDocument: 'after' });
  if (!user) throw ApiError.notFound('Customer not found');
  if (status === 'blocked') await tokenService.revokeAllForUser(id);
  return { _id: user._id, status: user.status };
}

async function adminAddNote(id, text, actor) {
  const user = await User.findByIdAndUpdate(id, { $push: { staffNotes: { $each: [{ text, by: actor._id, at: new Date() }], $slice: -100 } } }, { returnDocument: 'after' }).select('staffNotes').populate('staffNotes.by', 'name');
  if (!user) throw ApiError.notFound('Customer not found');
  return user.staffNotes;
}

// ---- staff management ----
async function listStaff() {
  return User.find({ role: { $ne: 'customer' } }).select('name email role status lastLoginAt createdAt').sort({ createdAt: 1 }).lean();
}

async function createStaff({ name, email, password, role }) {
  if (await User.exists({ email: email.toLowerCase() })) throw ApiError.conflict('Email already in use');
  const u = await User.create({ name, email, role, passwordHash: await User.hashPassword(password), emailVerified: true });
  return u.toSafeJSON();
}

async function updateStaff(id, { role, status }, actor) {
  if (String(id) === String(actor._id) && role && role !== actor.role) throw ApiError.badRequest('You cannot change your own role');
  const u = await User.findOne({ _id: id, role: { $ne: 'customer' } });
  if (!u) throw ApiError.notFound('Staff member not found');
  if (u.role === 'super_admin' && role && role !== 'super_admin') {
    const supers = await User.countDocuments({ role: 'super_admin', status: 'active' });
    if (supers <= 1) throw ApiError.badRequest('At least one active Super Admin is required');
  }
  if (role) u.role = role;
  if (status) u.status = status;
  await u.save();
  if (status === 'blocked') await tokenService.revokeAllForUser(u._id);
  return u.toSafeJSON();
}

module.exports = {
  updateProfile, updatePreferences, registerPushToken, removePushToken, listAddresses, createAddress, updateAddress, deleteAddress,
  adminListCustomers, adminGetCustomer, adminSetStatus, adminAddNote, listStaff, createStaff, updateStaff,
};
