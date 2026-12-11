'use strict';
const crypto = require('crypto');

const GUEST_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;

/** Assigns a request id and reads the guest id header used for guest carts / guest AI chat. */
function requestContext(req, res, next) {
  req.id = req.headers['x-request-id'] && /^[\w-]{8,64}$/.test(req.headers['x-request-id']) ? req.headers['x-request-id'] : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  const gid = req.headers['x-guest-id'];
  req.guestId = typeof gid === 'string' && GUEST_ID_RE.test(gid) ? gid : null;
  next();
}

/** Simple per-request timeout guard so slow handlers return 503 instead of hanging. */
const timeout = (ms) => (req, res, next) => {
  const t = setTimeout(() => {
    if (!res.headersSent) res.status(503).json({ success: false, code: 'TIMEOUT', message: 'Request timed out', data: null });
  }, ms);
  res.on('finish', () => clearTimeout(t));
  res.on('close', () => clearTimeout(t));
  next();
};

module.exports = { requestContext, timeout, GUEST_ID_RE };
