'use strict';
const mongoose = require('mongoose');
const { ZodError } = require('zod');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const env = require('../config/env');

function notFound(req, _res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let error = err;
  if (err instanceof ZodError) {
    error = ApiError.badRequest('Validation failed', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  } else if (err instanceof mongoose.Error.CastError) {
    error = ApiError.badRequest(`Invalid ${err.path}`);
  } else if (err instanceof mongoose.Error.ValidationError) {
    error = ApiError.badRequest('Validation failed', Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })));
  } else if (err && err.code === 11000) {
    error = ApiError.conflict(`Duplicate value for ${Object.keys(err.keyValue || {}).join(', ') || 'unique field'}`);
  } else if (err && err.name === 'MulterError') {
    error = ApiError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'File too large' : err.message);
  } else if (err && err.type === 'entity.parse.failed') {
    error = ApiError.badRequest('Malformed JSON body');
  } else if (err && err.type === 'entity.too.large') {
    error = new ApiError(413, 'Request body too large');
  } else if (!(err instanceof ApiError)) {
    error = new ApiError(500, 'Something went wrong. Please try again.');
    error.isOperational = false;
  }

  const status = error.statusCode || 500;
  const log = { requestId: req.id, method: req.method, url: req.originalUrl.split('?')[0], status };
  if (status >= 500) logger.error({ ...log, err: { message: err.message, stack: err.stack } }, 'Unhandled error');
  else logger.debug({ ...log, message: error.message }, 'Request error');

  const body = { success: false, message: error.message, code: error.code || 'INTERNAL_ERROR', data: null, requestId: req.id };
  if (error.details) body.errors = error.details;
  if (!env.isProd && status >= 500 && !env.isTest) body.debug = err.message; // never stack traces, and never in production
  res.status(status).json(body);
}

module.exports = { notFound, errorHandler };
