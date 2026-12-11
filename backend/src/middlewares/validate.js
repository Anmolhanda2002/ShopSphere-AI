'use strict';
const ApiError = require('../utils/ApiError');

/**
 * Validates req.body / req.query / req.params against zod schemas.
 * Parsed (coerced, stripped) values replace the originals so unknown keys never reach services.
 */
const validate = (schemas) => (req, _res, next) => {
  const errors = [];
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part] ?? {});
    if (!r.success) {
      for (const issue of r.error.issues) errors.push({ location: part, path: issue.path.join('.'), message: issue.message });
    } else {
      req[part] = r.data;
    }
  }
  if (errors.length) return next(ApiError.badRequest('Validation failed', errors));
  return next();
};

module.exports = validate;
