'use strict';
const crypto = require('crypto');
const env = require('../config/env');

const key = crypto.createHash('sha256').update(env.ENCRYPTION_KEY).digest();

/** AES-256-GCM encryption for secrets stored in DB (e.g. AI provider API keys). */
function encrypt(plain) {
  if (!plain) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}
function decrypt(payload) {
  if (!payload) return null;
  const [iv, tag, data] = payload.split('.').map((p) => Buffer.from(p, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');
const hmacSha256 = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
module.exports = { encrypt, decrypt, sha256, randomToken, hmacSha256, safeEqual };
