'use strict';
const env = require('../config/env');
const authService = require('../services/authService');
const cartService = require('../services/cartService');
const tokenService = require('../services/tokenService');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/apiResponse');

const COOKIE = 'ss_rt';
const cookieOpts = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'strict',
  path: '/api/v1/auth',
  maxAge: tokenService.durationMs(env.REFRESH_TOKEN_EXPIRY),
});

const meta = (req) => ({ userAgent: req.headers['user-agent'], ip: req.ip });

/**
 * Web clients get the refresh token in an httpOnly SameSite=strict cookie (never readable by JS);
 * mobile clients (client: 'mobile') receive it in the body and keep it in SecureStore.
 */
function respondWithSession(req, res, session, status = 200, message = 'OK') {
  const mobile = req.body?.client === 'mobile' || req.headers['x-client'] === 'mobile';
  const data = { user: session.user, accessToken: session.accessToken };
  if (mobile) data.refreshToken = session.refreshToken;
  else res.cookie(COOKIE, session.refreshToken, cookieOpts());
  return status === 201 ? created(res, data, message) : ok(res, data, message);
}

/** CSRF defence for cookie-authenticated endpoints: require a custom header (forces a CORS preflight). */
function assertCsrf(req) {
  if (req.cookies?.[COOKIE] && !req.body?.refreshToken && req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    throw ApiError.forbidden('Missing X-Requested-With header');
  }
}

module.exports = {
  async register(req, res) {
    const session = await authService.register(req.body, meta(req));
    await cartService.mergeGuestCart(session.user._id, req.guestId);
    respondWithSession(req, res, session, 201, 'Account created. Please verify your email.');
  },
  async login(req, res) {
    const session = await authService.login(req.body, meta(req));
    await cartService.mergeGuestCart(session.user._id, req.guestId);
    respondWithSession(req, res, session, 200, 'Signed in');
  },
  async adminLogin(req, res) {
    const session = await authService.login(req.body, meta(req), { staffOnly: true });
    respondWithSession(req, res, session, 200, 'Signed in');
  },
  async refresh(req, res) {
    assertCsrf(req);
    const token = req.body?.refreshToken || req.cookies?.[COOKIE];
    const session = await authService.refresh(token, meta(req));
    respondWithSession(req, res, session, 200, 'Token refreshed');
  },
  async logout(req, res) {
    assertCsrf(req);
    await authService.logout(req.body?.refreshToken || req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, { path: '/api/v1/auth' });
    ok(res, null, 'Signed out');
  },
  async forgotPassword(req, res) {
    await authService.forgotPassword(req.body.email);
    ok(res, null, 'If an account exists for that email, a reset link has been sent.');
  },
  async resetPassword(req, res) {
    await authService.resetPassword(req.body.token, req.body.password);
    res.clearCookie(COOKIE, { path: '/api/v1/auth' });
    ok(res, null, 'Password updated. Please sign in.');
  },
  async verifyEmail(req, res) {
    ok(res, await authService.verifyEmail(req.body.token), 'Email verified');
  },
  async resendVerification(req, res) {
    await authService.resendVerification(req.user.id);
    ok(res, null, 'Verification email sent');
  },
  async me(req, res) {
    ok(res, await authService.me(req.user.id));
  },
  async changePassword(req, res) {
    await authService.changePassword(req.user.id, req.body.currentPassword, req.body.newPassword);
    res.clearCookie(COOKIE, { path: '/api/v1/auth' });
    ok(res, null, 'Password changed. Please sign in again on your devices.');
  },
};
