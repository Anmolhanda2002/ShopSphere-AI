'use strict';
const pino = require('pino');
const env = require('./env');

const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization', 'req.headers.cookie', '*.password', '*.passwordHash', '*.token',
      '*.refreshToken', '*.accessToken', '*.apiKey', '*.cardNumber', '*.cvv', 'res.headers["set-cookie"]',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'shopsphere-api' },
});

module.exports = logger;
