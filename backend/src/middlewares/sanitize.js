'use strict';

/**
 * MongoDB operator-injection protection: removes keys beginning with `$` or containing `.`
 * from body, query and params (recursively). Combined with zod validation on every route.
 */
function clean(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  if (Buffer.isBuffer(value)) return value;
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      delete value[key];
    } else {
      value[key] = clean(value[key], depth + 1);
    }
  }
  return value;
}

function mongoSanitize(req, _res, next) {
  if (req.body && !Buffer.isBuffer(req.body)) clean(req.body);
  if (req.query) clean(req.query);
  if (req.params) clean(req.params);
  next();
}

module.exports = { mongoSanitize, clean };
