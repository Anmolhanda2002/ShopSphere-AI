'use strict';
class ApiError extends Error {
  constructor(statusCode, message, details, code) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.code = code;
    this.isOperational = true;
  }
  static badRequest(msg = 'Bad request', details) { return new ApiError(400, msg, details, 'BAD_REQUEST'); }
  static unauthorized(msg = 'Authentication required') { return new ApiError(401, msg, undefined, 'UNAUTHORIZED'); }
  static forbidden(msg = 'You do not have permission to perform this action') { return new ApiError(403, msg, undefined, 'FORBIDDEN'); }
  static notFound(msg = 'Resource not found') { return new ApiError(404, msg, undefined, 'NOT_FOUND'); }
  static conflict(msg = 'Conflict', details) { return new ApiError(409, msg, details, 'CONFLICT'); }
  static unprocessable(msg = 'Unprocessable', details) { return new ApiError(422, msg, details, 'UNPROCESSABLE'); }
  static tooMany(msg = 'Too many requests') { return new ApiError(429, msg, undefined, 'RATE_LIMITED'); }
  static unavailable(msg = 'Service unavailable') { return new ApiError(503, msg, undefined, 'UNAVAILABLE'); }
}
module.exports = ApiError;
