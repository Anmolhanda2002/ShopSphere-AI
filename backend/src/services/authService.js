'use strict';
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const tokenService = require('./tokenService');
const roleService = require('./roleService');
const { sha256, randomToken } = require('../utils/crypto');
const { sendEmail } = require('../integrations/email/emailService');

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

async function buildSession(user, meta) {
  const accessToken = tokenService.signAccessToken(user);
  const refreshToken = await tokenService.issueRefreshToken(user._id, meta);
  const permissions = await roleService.getPermissions(user.role);
  return { user: { ...user.toSafeJSON(), permissions }, accessToken, refreshToken };
}

async function sendVerificationEmail(user) {
  const token = randomToken(24);
  user.emailVerifyTokenHash = sha256(token);
  await user.save();
  await sendEmail({
    to: user.email,
    subject: 'Verify your ShopSphere email',
    title: `Welcome, ${user.name}!`,
    lines: ['Please confirm your email address to secure your account.'],
    cta: { label: 'Verify email', url: `${env.CLIENT_URL}/verify-email?token=${token}` },
  });
}

async function register({ name, email, password, phone }, meta) {
  const exists = await User.exists({ email: email.toLowerCase() });
  if (exists) throw ApiError.conflict('An account with this email already exists');
  const user = await User.create({ name, email, phone, passwordHash: await User.hashPassword(password), role: 'customer' });
  await sendVerificationEmail(user);
  return buildSession(user, meta);
}

async function login({ email, password }, meta, { staffOnly = false } = {}) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash +loginAttempts +lockUntil');
  // Same message for unknown email and wrong password to avoid account enumeration.
  const invalid = ApiError.unauthorized('Invalid email or password');
  if (!user) throw invalid;
  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new ApiError(423, 'Account temporarily locked after too many failed attempts. Try again later.', undefined, 'LOCKED');
  }
  const ok = await user.comparePassword(password);
  if (!ok) {
    user.loginAttempts = (user.loginAttempts || 0) + 1;
    if (user.loginAttempts >= MAX_ATTEMPTS) { user.lockUntil = new Date(Date.now() + LOCK_MS); user.loginAttempts = 0; }
    await user.save();
    throw invalid;
  }
  if (user.status === 'blocked') throw ApiError.forbidden('This account has been blocked. Contact support.');
  if (staffOnly && user.role === 'customer') throw ApiError.forbidden('Staff access only');
  user.loginAttempts = 0;
  user.lockUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  return buildSession(user, meta);
}

async function refresh(refreshToken, meta) {
  const { userId, refreshToken: next } = await tokenService.rotateRefreshToken(refreshToken, meta);
  const user = await User.findById(userId);
  if (!user || user.status === 'blocked') throw ApiError.unauthorized('Account unavailable');
  const permissions = await roleService.getPermissions(user.role);
  return { user: { ...user.toSafeJSON(), permissions }, accessToken: tokenService.signAccessToken(user), refreshToken: next };
}

async function logout(refreshToken) {
  await tokenService.revokeRefreshToken(refreshToken);
}

async function forgotPassword(email) {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) return; // do not reveal whether the account exists
  const token = randomToken(24);
  user.resetTokenHash = sha256(token);
  user.resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();
  await sendEmail({
    to: user.email,
    subject: 'Reset your ShopSphere password',
    title: 'Password reset',
    lines: ['We received a request to reset your password. This link expires in 1 hour.', 'If you did not request this, you can ignore this email.'],
    cta: { label: 'Reset password', url: `${env.CLIENT_URL}/reset-password?token=${token}` },
  });
}

async function resetPassword(token, password) {
  const user = await User.findOne({ resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() } }).select('+resetTokenHash +resetTokenExpires');
  if (!user) throw ApiError.badRequest('Reset link is invalid or has expired');
  user.passwordHash = await User.hashPassword(password);
  user.resetTokenHash = undefined;
  user.resetTokenExpires = undefined;
  await user.save();
  await tokenService.revokeAllForUser(user._id); // sign out every device
}

async function verifyEmail(token) {
  const user = await User.findOne({ emailVerifyTokenHash: sha256(token) }).select('+emailVerifyTokenHash');
  if (!user) throw ApiError.badRequest('Verification link is invalid or already used');
  user.emailVerified = true;
  user.emailVerifyTokenHash = undefined;
  await user.save();
  return user.toSafeJSON();
}

async function resendVerification(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound();
  if (user.emailVerified) throw ApiError.badRequest('Email already verified');
  await sendVerificationEmail(user);
}

async function changePassword(userId, currentPassword, newPassword) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user || !(await user.comparePassword(currentPassword))) throw ApiError.badRequest('Current password is incorrect');
  user.passwordHash = await User.hashPassword(newPassword);
  await user.save();
  await tokenService.revokeAllForUser(user._id);
}

async function me(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found');
  const permissions = await roleService.getPermissions(user.role);
  return { ...user.toSafeJSON(), permissions };
}

module.exports = { register, login, refresh, logout, forgotPassword, resetPassword, verifyEmail, resendVerification, changePassword, me };
