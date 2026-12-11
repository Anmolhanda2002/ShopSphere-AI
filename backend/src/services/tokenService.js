'use strict';
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../config/env');
const RefreshToken = require('../models/RefreshToken');
const ApiError = require('../utils/ApiError');
const { sha256, randomToken } = require('../utils/crypto');

function durationMs(spec) {
  const m = /^(\d+)\s*([smhd])$/.exec(String(spec).trim());
  if (!m) return 30 * 86400000;
  return Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
}

function signAccessToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, env.JWT_ACCESS_SECRET, { expiresIn: env.ACCESS_TOKEN_EXPIRY, algorithm: 'HS256' });
}

async function issueRefreshToken(userId, meta = {}, family = crypto.randomUUID()) {
  const token = randomToken(32); // opaque, high-entropy; only its keyed hash is stored
  await RefreshToken.create({
    user: userId,
    tokenHash: sha256(token + env.JWT_REFRESH_SECRET),
    family,
    expiresAt: new Date(Date.now() + durationMs(env.REFRESH_TOKEN_EXPIRY)),
    userAgent: meta.userAgent?.slice(0, 200),
    ip: meta.ip,
  });
  return token;
}

/**
 * Refresh token rotation with reuse detection: a token can be used exactly once. Presenting an
 * already-rotated token revokes the entire token family (likely theft).
 */
async function rotateRefreshToken(token, meta = {}) {
  if (!token) throw ApiError.unauthorized('Refresh token missing');
  const record = await RefreshToken.findOne({ tokenHash: sha256(token + env.JWT_REFRESH_SECRET) });
  if (!record) throw ApiError.unauthorized('Invalid refresh token');
  if (record.revokedAt) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
    throw ApiError.unauthorized('Refresh token reuse detected; please sign in again');
  }
  if (record.expiresAt < new Date()) throw ApiError.unauthorized('Refresh token expired');
  const next = await issueRefreshToken(record.user, meta, record.family);
  // Conditional update guards against two concurrent rotations of the same token.
  const res = await RefreshToken.updateOne({ _id: record._id, revokedAt: null }, { revokedAt: new Date(), replacedBy: sha256(next) });
  if (res.modifiedCount !== 1) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
    throw ApiError.unauthorized('Refresh token already used');
  }
  return { userId: record.user, refreshToken: next };
}

async function revokeRefreshToken(token) {
  if (!token) return;
  await RefreshToken.updateOne({ tokenHash: sha256(token + env.JWT_REFRESH_SECRET), revokedAt: null }, { revokedAt: new Date() });
}

async function revokeAllForUser(userId) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
}

module.exports = { signAccessToken, issueRefreshToken, rotateRefreshToken, revokeRefreshToken, revokeAllForUser, durationMs };
