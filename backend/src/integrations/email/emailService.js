'use strict';
const nodemailer = require('nodemailer');
const env = require('../../config/env');
const logger = require('../../config/logger');

let transporter;
/** Outbox of the last messages in non-SMTP mode (dev/test) – lets tests read verification links. */
const devOutbox = [];

function getTransporter() {
  if (transporter) return transporter;
  if (env.EMAIL_HOST) {
    transporter = nodemailer.createTransport({
      host: env.EMAIL_HOST,
      port: env.EMAIL_PORT,
      secure: env.EMAIL_PORT === 465,
      auth: env.EMAIL_USER ? { user: env.EMAIL_USER, pass: env.EMAIL_PASSWORD } : undefined,
    });
  } else {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  }
  return transporter;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(title, bodyLines, cta) {
  const lines = bodyLines.map((l) => `<p style="margin:0 0 12px;color:#334155">${escapeHtml(l)}</p>`).join('');
  const button = cta ? `<p><a href="${encodeURI(cta.url)}" style="background:#0f172a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${escapeHtml(cta.label)}</a></p>` : '';
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px"><h2 style="color:#0f172a">${escapeHtml(title)}</h2>${lines}${button}<p style="color:#94a3b8;font-size:12px;margin-top:24px">ShopSphere AI</p></div>`;
}

async function sendEmail({ to, subject, title, lines = [], cta }) {
  const message = { from: env.EMAIL_FROM, to, subject, html: layout(title || subject, lines, cta), text: [...lines, cta ? `${cta.label}: ${cta.url}` : ''].join('\n') };
  const info = await getTransporter().sendMail(message);
  if (!env.EMAIL_HOST) {
    devOutbox.unshift({ to, subject, text: message.text, at: new Date() });
    devOutbox.length = Math.min(devOutbox.length, 50);
    logger.info({ to: '[redacted]', subject }, 'Email captured in dev outbox (no SMTP configured)');
  }
  return info;
}

module.exports = { sendEmail, devOutbox };
