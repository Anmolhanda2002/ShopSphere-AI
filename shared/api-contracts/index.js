/**
 * ShopSphere AI — API contract (documentation-as-code for all clients).
 * Mirrors backend/src/utils/apiResponse.js, backend/src/middlewares/errorHandler.js and
 * backend/src/utils/pagination.js. See ./README.md for the full description.
 */

/**
 * @typedef {Object} Pagination
 * @property {number} page
 * @property {number} limit
 * @property {number} total
 * @property {number} totalPages
 * @property {boolean} hasNextPage
 * @property {boolean} hasPrevPage
 */

/**
 * Successful response envelope.
 * @template T
 * @typedef {Object} ApiSuccess
 * @property {true} success
 * @property {string} message
 * @property {T} data
 * @property {Pagination} [pagination]  present on paginated list endpoints
 * @property {Object} [meta]             e.g. facets on product listings
 */

/**
 * Error response envelope.
 * @typedef {Object} ApiErrorBody
 * @property {false} success
 * @property {string} message      human readable, safe to show
 * @property {string} code         one of ERROR_CODES (shared/constants)
 * @property {null} data
 * @property {string} [requestId]  echo of the X-Request-Id response header
 * @property {{location?: 'params'|'query'|'body', path: string, message: string}[]} [errors]  validation details
 */

/**
 * Voice/assistant navigation object returned by the backend. Clients must only ever open
 * `route` (web) or `screen` (mobile); never build URLs from free text.
 * @typedef {Object} Navigation
 * @property {string} target   allowlisted key of NAVIGATION_TARGETS
 * @property {string} route    web route incl. query string
 * @property {string} screen   Expo Router path
 * @property {Object<string,string>} params
 * @property {string} query    serialised filter query ('' when none)
 */

/** True when a parsed body is a success envelope. */
export function isApiSuccess(body) {
  return Boolean(body && typeof body === 'object' && body.success === true && 'data' in body);
}

/** Returns `data` from a success envelope or throws an Error carrying status/code/errors. */
export function unwrap(body, status) {
  if (isApiSuccess(body)) return body.data;
  const err = new Error(body?.message || 'Request failed');
  err.status = status;
  err.code = body?.code || 'INTERNAL_ERROR';
  err.errors = body?.errors;
  err.requestId = body?.requestId;
  throw err;
}

/**
 * Server-Sent Event names emitted by POST /api/v1/ai/chat/stream, in order:
 * meta {conversationId, requestId} -> status* {tool} -> delta* {text} -> final {conversationId, message, requestId} -> done {}
 * On failure: error {message, code}. Comment lines (": ping") are heartbeats every 15 s.
 */
export const AI_STREAM_EVENTS = Object.freeze(['meta', 'status', 'delta', 'final', 'done', 'error']);
