'use strict';
const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema(
  {
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    senderType: { type: String, enum: ['customer', 'agent', 'system'], required: true },
    senderName: String,
    body: { type: String, maxlength: 5000 },
    attachments: [{ url: String, name: String, mimeType: String, size: Number, _id: false }],
    isInternal: { type: Boolean, default: false }, // internal staff note, never sent to customers
    clientMessageId: String, // client-generated id for de-duplication on reconnect
    deliveredAt: Date,
    readAt: Date,
  },
  { timestamps: true },
);
chatMessageSchema.index({ conversation: 1, createdAt: 1 });
chatMessageSchema.index({ conversation: 1, clientMessageId: 1 }, { unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } } });

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
