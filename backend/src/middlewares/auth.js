'use strict';
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const User = require('../models/User');
const roleService = require('../services/roleService');

function extractToken(req) {
  const h = req.headers.authorization;
  if (h && h.startsWith('Bearer ')) return h.slice(7);
  return null;
}

async function resolveUser(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
  } catch (e) {
    throw ApiError.unauthorized(e.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token');
  }
  const user = await User.findById(payload.sub).lean();
  if (!user) throw ApiError.unauthorized('Account not found');
  if (user.status === 'blocked') throw ApiError.forbidden('Account is blocked');
  // tokenVersion-free design: blocked/deleted users are rejected on every request; refresh tokens are revocable.
  const permissions = await roleService.getPermissions(user.role);
  return { id: String(user._id), _id: user._id, email: user.email, name: user.name, role: user.role, permissions, isStaff: user.role !== 'customer' };
}

/** Requires a valid access token. */
async function authenticate(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) throw ApiError.unauthorized();
    req.user = await resolveUser(token);
    next();
  } catch (e) { next(e); }
}

/** Attaches req.user when a valid token is present; never fails for anonymous requests. */
async function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) return next();
  try { req.user = await resolveUser(token); } catch { /* treat as anonymous */ }
  return next();
}

/** Backend-enforced permission check (all listed permissions are required). */
const requirePermission = (...perms) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  const missing = perms.filter((p) => !req.user.permissions.includes(p));
  if (missing.length) return next(ApiError.forbidden());
  return next();
};

const requireStaff = (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!req.user.isStaff) return next(ApiError.forbidden('Staff access only'));
  return next();
};

module.exports = { authenticate, optionalAuth, requirePermission, requireStaff, resolveUser };
