'use strict';
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ROLE_DEFINITIONS } = require('../constants');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.keys(ROLE_DEFINITIONS), default: 'customer', index: true },
    status: { type: String, enum: ['active', 'blocked'], default: 'active', index: true },
    avatar: String,
    emailVerified: { type: Boolean, default: false },
    emailVerifyTokenHash: { type: String, select: false },
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
    loginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastLoginAt: Date,
    preferences: {
      notifications: {
        inApp: { type: Boolean, default: true },
        email: { type: Boolean, default: true },
        sms: { type: Boolean, default: false },
        push: { type: Boolean, default: true },
      },
      marketing: { type: Boolean, default: false },
      personalization: { type: Boolean, default: true },
    },
    pushTokens: [{ token: String, platform: { type: String, enum: ['expo', 'web'] }, addedAt: { type: Date, default: Date.now } }],
    staffNotes: [{ text: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }],
    savedPaymentRefs: [{ provider: String, customerRef: String, label: String }],
    totalSpent: { type: Number, default: 0 },
    orderCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

userSchema.index({ createdAt: -1 });
userSchema.index({ name: 'text', email: 'text' });

userSchema.methods.comparePassword = function comparePassword(plain) {
  return bcrypt.compare(plain, this.passwordHash);
};
userSchema.statics.hashPassword = (plain) => bcrypt.hash(plain, 12);
userSchema.methods.toSafeJSON = function toSafeJSON() {
  const o = this.toObject({ virtuals: false });
  delete o.passwordHash; delete o.emailVerifyTokenHash; delete o.resetTokenHash; delete o.resetTokenExpires;
  delete o.loginAttempts; delete o.lockUntil; delete o.pushTokens; delete o.staffNotes; delete o.__v;
  return o;
};

module.exports = mongoose.model('User', userSchema);
