'use strict';
/** Consistent response envelope: { success, message, data, pagination?, meta? } */
function send(res, { status = 200, message = 'OK', data = null, pagination, meta } = {}) {
  const body = { success: status < 400, message, data };
  if (pagination) body.pagination = pagination;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}
const ok = (res, data, message = 'OK', extra = {}) => send(res, { data, message, ...extra });
const created = (res, data, message = 'Created') => send(res, { status: 201, data, message });
module.exports = { send, ok, created };
