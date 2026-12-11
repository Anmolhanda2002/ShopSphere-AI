'use strict';
const shoppingAgent = require('../ai/agents/shoppingAgent');
const memory = require('../ai/memory/conversationMemory');
const voiceService = require('../ai/voice/voiceService');
const ApiError = require('../utils/ApiError');
const { ok } = require('../utils/apiResponse');

module.exports = {
  async chat(req, res) {
    const r = await shoppingAgent.chat({ user: req.user, guestId: req.guestId, conversationId: req.body.conversationId, message: req.body.message, channel: req.body.channel || 'web', uiContext: req.body.context || {} });
    ok(res, r, 'OK');
  },

  /** Server-Sent Events stream: meta -> status* -> delta* -> final -> done. */
  async chatStream(req, res) {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    const send = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);
    try {
      await shoppingAgent.chat({ user: req.user, guestId: req.guestId, conversationId: req.body.conversationId, message: req.body.message, channel: req.body.channel || 'web', uiContext: req.body.context || {}, stream: true, onEvent: send });
      send('done', {});
    } catch (err) {
      send('error', { message: err instanceof ApiError ? err.message : 'The assistant is unavailable right now.', code: err.code });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  },
  async conversations(req, res) {
    if (!req.user && !req.guestId) throw ApiError.unauthorized();
    ok(res, await memory.list(req.user, req.guestId, { page: Number(req.query.page) || 1 }));
  },
  async conversation(req, res) { ok(res, await memory.getWithMessages(req.user, req.guestId, req.params.id)); },
  async deleteConversation(req, res) { await memory.remove(req.user, req.guestId, req.params.id); ok(res, null, 'Conversation deleted'); },
  async feedback(req, res) { ok(res, await shoppingAgent.feedback(req.user, req.guestId, req.body), 'Thanks for the feedback'); },
  async health(_req, res) { ok(res, await shoppingAgent.health()); },

  // ---- voice ----
  async transcribe(req, res) { ok(res, await voiceService.transcribe(req.file, { language: req.body?.language })); },
  async interpret(req, res) {
    const context = { ...(req.body.context || {}), guestId: req.guestId };
    ok(res, await voiceService.interpret({ transcript: req.body.transcript, context, user: req.user, platform: req.body.platform, sessionId: req.body.sessionId }));
  },
  async execute(req, res) {
    const r = await voiceService.execute({ ...req.body, user: req.user, guestId: req.guestId });
    ok(res, r, r.message || 'OK');
  },
  async capabilities(_req, res) { ok(res, voiceService.capabilities()); },
};
