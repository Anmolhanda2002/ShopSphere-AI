'use strict';
const mongoose = require('mongoose');
const AIConversation = require('../../models/AIConversation');
const AIMessage = require('../../models/AIMessage');
const ApiError = require('../../utils/ApiError');

/** Loads a conversation the requester owns (user or guest) or creates a new one. */
async function getOrCreate({ conversationId, user, guestId, channel }) {
  if (conversationId) {
    if (!mongoose.isValidObjectId(conversationId)) throw ApiError.notFound('Conversation not found');
    const c = await AIConversation.findOne({ _id: conversationId, deletedAt: null });
    const owns = c && ((user && String(c.user) === String(user.id)) || (!user && !c.user && guestId && c.guestId === guestId));
    if (!owns) throw ApiError.notFound('Conversation not found');
    return { conversation: c, isNew: false };
  }
  if (!user && !guestId) throw ApiError.badRequest('Sign in or send an X-Guest-Id header to chat');
  const conversation = await AIConversation.create({ user: user?.id, guestId: user ? undefined : guestId, channel });
  return { conversation, isNew: true };
}

/** Recent turns formatted for the LLM (bounded to keep context small). */
async function recentTurns(conversationId, limit = 10) {
  const msgs = await AIMessage.find({ conversation: conversationId, role: { $in: ['user', 'assistant'] } }).sort({ createdAt: -1 }).limit(limit).lean();
  return msgs.reverse().map((m) => ({ role: m.role, content: (m.content || '').slice(0, 1500) }));
}

async function list(user, guestId, { page = 1, limit = 20 } = {}) {
  const filter = { deletedAt: null, ...(user ? { user: user.id } : { guestId, user: null }) };
  return AIConversation.find(filter).sort({ lastMessageAt: -1 }).skip((page - 1) * limit).limit(limit).select('title channel messageCount lastMessageAt createdAt').lean();
}

async function getWithMessages(user, guestId, id) {
  const { conversation } = await getOrCreate({ conversationId: id, user, guestId });
  const messages = await AIMessage.find({ conversation: conversation._id, role: { $in: ['user', 'assistant'] } }).sort({ createdAt: 1 }).limit(200).select('-toolCalls').lean();
  return { conversation: conversation.toObject(), messages };
}

async function remove(user, guestId, id) {
  const { conversation } = await getOrCreate({ conversationId: id, user, guestId });
  conversation.deletedAt = new Date();
  await conversation.save();
  await AIMessage.deleteMany({ conversation: conversation._id });
}

module.exports = { getOrCreate, recentTurns, list, getWithMessages, remove };
