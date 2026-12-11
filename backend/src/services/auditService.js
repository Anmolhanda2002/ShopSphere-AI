'use strict';
const AuditLog = require('../models/AuditLog');
const logger = require('../config/logger');

const SENSITIVE = /password|secret|token|apikey|api_key|cvv|card/i;

/** Records who did what. Values of sensitive fields are never stored, only the field names. */
async function record(req, action, { entityType, entityId, summary, changes } = {}) {
  try {
    let safeChanges;
    if (changes && typeof changes === 'object') {
      safeChanges = {};
      for (const [k, v] of Object.entries(changes)) safeChanges[k] = SENSITIVE.test(k) ? '[REDACTED]' : v;
    }
    await AuditLog.create({
      actor: req?.user?._id,
      actorEmail: req?.user?.email,
      actorRole: req?.user?.role,
      action,
      entityType,
      entityId: entityId ? String(entityId) : undefined,
      summary,
      changes: safeChanges,
      ip: req?.ip,
      requestId: req?.id,
    });
  } catch (err) {
    logger.error({ err: err.message, action }, 'Failed to write audit log');
  }
}

module.exports = { record };
