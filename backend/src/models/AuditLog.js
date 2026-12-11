'use strict';
const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorEmail: String,
    actorRole: String,
    action: { type: String, required: true, index: true }, // e.g. product.update
    entityType: { type: String, index: true },
    entityId: String,
    summary: String,
    changes: mongoose.Schema.Types.Mixed, // field names changed (values redacted for sensitive fields)
    ip: String,
    requestId: String,
  },
  { timestamps: true },
);
auditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
