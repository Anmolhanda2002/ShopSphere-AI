'use strict';
const { Server } = require('socket.io');
const env = require('../config/env');
const logger = require('../config/logger');
const { createRedisConnection } = require('../config/redis');
const { resolveUser } = require('../middlewares/auth');
const supportService = require('../services/supportService');
const { setIO } = require('./io');

/**
 * Socket.IO: authenticated real-time channel for notifications, order updates and support chat.
 * MongoDB is the source of truth for messages; sockets only deliver. With REDIS_URL the Redis
 * adapter fans events out across multiple API instances.
 */
const online = new Map(); // userId -> connection count (per instance; presence is best-effort)

function initSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
    pingInterval: 25000,
    pingTimeout: 20000,
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  if (env.REDIS_URL) {
    const { createAdapter } = require('@socket.io/redis-adapter');
    io.adapter(createAdapter(createRedisConnection(), createRedisConnection()));
    logger.info('Socket.IO Redis adapter enabled');
  }

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('unauthorized'));
      socket.user = await resolveUser(token);
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket;
    socket.join(`user:${user.id}`);
    const isAgent = user.permissions.includes('support:read');
    if (isAgent) socket.join('staff');
    online.set(user.id, (online.get(user.id) || 0) + 1);
    if (online.get(user.id) === 1) io.to('staff').emit('presence:update', { userId: user.id, online: true, role: user.role });

    socket.on('support:join', async ({ conversationId } = {}, ack) => {
      try {
        const { c } = await supportService.access(user, conversationId);
        socket.join(supportService.room(c._id));
        socket.to(supportService.room(c._id)).emit('presence:update', { userId: user.id, online: true, conversationId: c._id, isAgent });
        const counterpart = isAgent ? String(c.customer) : String(c.assignedTo || '');
        ack?.({ ok: true, counterpartOnline: Boolean(counterpart && online.get(counterpart)) });
      } catch (e) { ack?.({ ok: false, error: e.message }); }
    });

    socket.on('support:leave', ({ conversationId } = {}) => socket.leave(supportService.room(conversationId)));

    socket.on('support:typing', async ({ conversationId, typing } = {}) => {
      if (!socket.rooms.has(supportService.room(conversationId))) return;
      socket.to(supportService.room(conversationId)).emit('support:typing', { conversationId, userId: user.id, name: user.name, isAgent, typing: Boolean(typing) });
    });

    socket.on('support:message', async ({ conversationId, body, attachments, clientMessageId, isInternal } = {}, ack) => {
      try {
        const msg = await supportService.sendMessage(user, conversationId, { body, attachments, clientMessageId, isInternal: Boolean(isInternal && isAgent) });
        ack?.({ ok: true, message: msg });
      } catch (e) { ack?.({ ok: false, error: e.message }); }
    });

    socket.on('support:read', async ({ conversationId } = {}, ack) => {
      try { ack?.({ ok: true, ...(await supportService.markRead(user, conversationId)) }); } catch (e) { ack?.({ ok: false, error: e.message }); }
    });

    socket.on('disconnect', () => {
      const n = (online.get(user.id) || 1) - 1;
      if (n <= 0) {
        online.delete(user.id);
        io.to('staff').emit('presence:update', { userId: user.id, online: false });
        for (const room of socket.rooms) if (room.startsWith('conversation:')) socket.to(room).emit('presence:update', { userId: user.id, online: false, conversationId: room.slice(13) });
      } else online.set(user.id, n);
    });
  });

  setIO(io);
  return io;
}

const isOnline = (userId) => Boolean(online.get(String(userId)));

module.exports = { initSockets, isOnline };
