'use strict';
const env = require('../../config/env');
const logger = require('../../config/logger');

/** SMS adapter. Twilio is implemented via its REST API; with SMS_PROVIDER=none, SMS is disabled. */
async function sendSms(to, body) {
  if (env.SMS_PROVIDER === 'none') return { skipped: true, reason: 'SMS provider not configured' };
  if (env.SMS_PROVIDER === 'twilio') {
    const auth = Buffer.from(`${env.SMS_ACCOUNT_SID}:${env.SMS_API_KEY}`).toString('base64');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.SMS_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: env.SMS_FROM, Body: body.slice(0, 320) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, 'SMS send failed');
      throw new Error(`SMS provider returned ${res.status}`);
    }
    return { sent: true };
  }
  return { skipped: true };
}

const isEnabled = () => env.SMS_PROVIDER !== 'none';

module.exports = { sendSms, isEnabled };
