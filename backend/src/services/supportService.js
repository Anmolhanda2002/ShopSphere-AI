'use strict';
const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const ChatMessage = require('../models/ChatMessage');
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { emitToRoom, emitToStaff, emitToUser } = require('../sockets/io');
const { bus, EVENTS } = require('../events/eventBus');
const { buildPagination } = require('../utils/pagination');
const { sanitizeText, escapeRegex } = require('../utils/text');
const { randomToken } = require('../utils/crypto');

const room = (id) => `conversation:${id}`;

function publicMessage(m) {
  const o = m.toObject ? m.toObject() : m;
  return { _id: o._id, conversation: o.conversation, sender: o.sender, senderType: o.senderType, senderName: o.senderName, body: o.body, attachments: o.attachments, isInternal: o.isInternal, clientMessageId: o.clientMessageId, deliveredAt: o.deliveredAt, readAt: o.readAt, createdAt: o.createdAt };
}

/** Loads a conversation the requester may access: its customer, or staff with support permission. */
async function access(requester, conversationId) {
  if (!mongoose.isValidObjectId(conversationId)) throw ApiError.notFound('Conversation not found');
  const c = await Conversation.findById(conversationId);
  if (!c) throw ApiError.notFound('Conversation not found');
  const isStaff = requester.permissions?.includes('support:read');
  if (!isStaff && String(c.customer) !== String(requester.id)) throw ApiError.notFound('Conversation not found');
  return { c, isStaff };
}

async function startConversation(user, { subject, message, orderId, source = 'web', aiConversationId }) {
  const conv = await Conversation.create({
    customer: user.id, subject: sanitizeText(subject || 'Support request', 120), source, order: orderId, aiConversation: aiConversationId,
    participants: [user.id], priority: source === 'ai_handoff' ? 'high' : 'normal',
  });
  await SupportTicket.create({ ticketNumber: `TK${Date.now().toString(36).toUpperCase()}${randomToken(2).toUpperCase()}`, user: user.id, conversation: conv._id, aiConversation: aiConversationId, order: orderId, subject: conv.subject, description: message, priority: conv.priority, category: orderId ? 'order' : 'other' });
  if (message) await sendMessage(user, conv._id, { body: message });
  emitToStaff('support:conversation', { type: 'created', conversationId: conv._id, subject: conv.subject });
  return Conversation.findById(conv._id).lean();
}

async function listMine(userId) {
  return Conversation.find({ customer: userId }).populate('assignedTo', 'name').sort({ lastMessageAt: -1 }).limit(50).lean();
}

async function getMessages(requester, conversationId, { before, limit = 50 } = {}) {
  const { c, isStaff } = await access(requester, conversationId);
  const filter = { conversation: c._id };
  if (!isStaff) filter.isInternal = false; // internal notes never reach customers
  if (before) filter.createdAt = { $lt: new Date(before) };
  const items = await ChatMessage.find(filter).sort({ createdAt: -1 }).limit(Math.min(limit, 100)).lean();
  return { conversation: await Conversation.findById(c._id).populate('assignedTo', 'name').populate('customer', 'name email').lean(), messages: items.reverse().map(publicMessage) };
}

async function sendMessage(requester, conversationId, { body, attachments = [], clientMessageId, isInternal = false }) {
  const { c, isStaff } = await access(requester, conversationId);
  if (c.status === 'closed' && !isStaff) {
    c.status = 'open'; c.closedAt = undefined; // customer writing again reopens
  }
  const text = sanitizeText(body, 5000);
  if (!text && !attachments.length) throw ApiError.badRequest('Message cannot be empty');
  if (isInternal && !isStaff) throw ApiError.forbidden();
  if (isStaff && !requester.permissions.includes('support:write')) throw ApiError.forbidden();
  let msg;
  try {
    msg = await ChatMessage.create({
      conversation: c._id, sender: requester.id, senderType: isStaff ? 'agent' : 'customer', senderName: requester.name,
      body: text, attachments, isInternal, clientMessageId, deliveredAt: new Date(),
    });
  } catch (e) {
    if (e.code === 11000 && clientMessageId) return publicMessage(await ChatMessage.findOne({ conversation: c._id, clientMessageId }));
    throw e;
  }
  if (!isInternal) {
    c.lastMessageAt = msg.createdAt;
    c.lastMessagePreview = text.slice(0, 140);
    if (isStaff) { c.unreadByCustomer += 1; if (c.status === 'open') c.status = 'pending'; if (!c.assignedTo) c.assignedTo = requester.id; } else { c.unreadByStaff += 1; c.status = 'open'; }
  }
  if (isStaff && !c.participants.map(String).includes(String(requester.id))) c.participants.push(requester.id);
  await c.save();
  const pm = publicMessage(msg);
  if (isInternal) emitToStaff('support:message', pm);
  else {
    emitToRoom(room(c._id), 'support:message', pm);
    emitToStaff('support:conversation', { type: 'message', conversationId: c._id, preview: c.lastMessagePreview, unreadByStaff: c.unreadByStaff });
    if (isStaff) {
      emitToUser(c.customer, 'support:message', pm);
      bus.emitSafe(EVENTS.SUPPORT_REPLY, { userId: c.customer, conversationId: c._id, preview: text.slice(0, 120) });
    }
  }
  return pm;
}

async function markRead(requester, conversationId) {
  const { c, isStaff } = await access(requester, conversationId);
  const senderType = isStaff ? 'customer' : 'agent';
  const now = new Date();
  await ChatMessage.updateMany({ conversation: c._id, senderType, readAt: null }, { readAt: now });
  if (isStaff) c.unreadByStaff = 0; else c.unreadByCustomer = 0;
  await c.save();
  emitToRoom(room(c._id), 'support:read', { conversationId: c._id, readBy: isStaff ? 'agent' : 'customer', at: now });
  return { readAt: now };
}

// ---- staff inbox ----
async function inbox({ status, assigned, priority, q, me, page = 1, limit = 30 }) {
  const filter = {};
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (assigned === 'me' && me) filter.assignedTo = me;
  if (assigned === 'unassigned') filter.assignedTo = null;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const users = await User.find({ $or: [{ name: re }, { email: re }] }).select('_id').limit(50).lean();
    filter.$or = [{ subject: re }, { customer: { $in: users.map((u) => u._id) } }];
  }
  const [items, total] = await Promise.all([
    Conversation.find(filter).populate('customer', 'name email').populate('assignedTo', 'name').sort({ lastMessageAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Conversation.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

async function staffUpdate(requester, conversationId, { assignedTo, priority, status }) {
  const { c } = await access(requester, conversationId);
  const system = [];
  if (assignedTo !== undefined) {
    if (assignedTo) {
      const agent = await User.findOne({ _id: assignedTo, role: { $ne: 'customer' } }).select('name').lean();
      if (!agent) throw ApiError.badRequest('Agent not found');
      c.assignedTo = agent._id;
      system.push(`Assigned to ${agent.name}`);
    } else { c.assignedTo = null; system.push('Unassigned'); }
  }
  if (priority) { c.priority = priority; system.push(`Priority set to ${priority}`); }
  if (status) {
    c.status = status;
    if (status === 'closed') { c.closedAt = new Date(); system.push('Conversation closed'); }
    if (status === 'open') { c.closedAt = undefined; system.push('Conversation reopened'); }
    await SupportTicket.updateOne({ conversation: c._id }, { status: status === 'closed' ? 'closed' : 'in_progress' });
  }
  await c.save();
  for (const text of system) {
    // eslint-disable-next-line no-await-in-loop
    const m = await ChatMessage.create({ conversation: c._id, senderType: 'system', body: `${text} by ${requester.name}`, isInternal: true });
    emitToStaff('support:message', publicMessage(m));
  }
  if (status) emitToRoom(room(c._id), 'support:status', { conversationId: c._id, status: c.status });
  emitToStaff('support:conversation', { type: 'updated', conversationId: c._id });
  return Conversation.findById(c._id).populate('assignedTo', 'name').populate('customer', 'name email').lean();
}

async function listAgents() {
  const roles = ['super_admin', 'admin', 'customer_support'];
  return User.find({ role: { $in: roles }, status: 'active' }).select('name email role').lean();
}

module.exports = { startConversation, listMine, getMessages, sendMessage, markRead, inbox, staffUpdate, listAgents, access, room };
