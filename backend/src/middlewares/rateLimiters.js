'use strict';
const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

const handler = (_req, res) => res.status(429).json({ success: false, code: 'RATE_LIMITED', message: 'Too many requests, please slow down.', data: null });
const make = (windowMs, limit, extra = {}) => rateLimit({
  windowMs, limit: env.isTest ? 10000 : limit, standardHeaders: 'draft-7', legacyHeaders: false, handler, ...extra,
});

module.exports = {
  apiLimiter: make(60 * 1000, 300),
  authLimiter: make(15 * 60 * 1000, 30, { skipSuccessfulRequests: true }),
  sensitiveLimiter: make(60 * 60 * 1000, 10), // forgot/reset password, verification
  aiLimiter: make(60 * 1000, 30),
  voiceLimiter: make(60 * 1000, 40),
  webhookLimiter: make(60 * 1000, 600),
};
