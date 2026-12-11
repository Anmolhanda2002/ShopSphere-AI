/**
 * Verifies that shared/constants mirrors the backend source of truth.
 *   cd shared && npm test
 * Requires backend dependencies to be installed (zod is loaded by the voice schema / validators).
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as shared from '../constants/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendSrc = path.resolve(here, '../../backend/src');
const require = createRequire(path.join(backendSrc, 'index.js'));

const c = require('./constants');
const { INTENTS } = require('./ai/voice/intentSchema');
const { TARGETS, FILTER_KEYS } = require('./ai/voice/navigation');
const validators = require('./validators');

const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const plain = (o) => JSON.parse(JSON.stringify(o));

check('ORDER_STATUS', () => assert.deepEqual(plain(shared.ORDER_STATUS), plain(c.ORDER_STATUS)));
check('ORDER_STATUS_LABELS covers every status', () => assert.deepEqual(Object.keys(shared.ORDER_STATUS_LABELS).sort(), Object.values(c.ORDER_STATUS).sort()));
check('ORDER_TRANSITIONS', () => assert.deepEqual(plain(shared.ORDER_TRANSITIONS), plain(c.ORDER_TRANSITIONS)));
check('CUSTOMER_CANCELLABLE', () => assert.deepEqual([...shared.CUSTOMER_CANCELLABLE], c.CUSTOMER_CANCELLABLE));
check('RETURN_WINDOW_DAYS', () => assert.equal(shared.RETURN_WINDOW_DAYS, c.RETURN_WINDOW_DAYS));
check('PAYMENT_STATUS', () => assert.deepEqual(plain(shared.PAYMENT_STATUS), plain(c.PAYMENT_STATUS)));
check('PERMISSIONS', () => assert.deepEqual(plain(shared.PERMISSIONS), plain(c.PERMISSIONS)));
check('ROLES', () => assert.deepEqual(plain(shared.ROLES), Object.fromEntries(Object.entries(c.ROLE_DEFINITIONS).map(([k, v]) => [k, v.name]))));
check('STAFF_ROLES', () => assert.deepEqual([...shared.STAFF_ROLES], c.STAFF_ROLES));
check('SORT_KEYS', () => assert.deepEqual([...shared.SORT_KEYS].sort(), Object.keys(c.SORT_OPTIONS).sort()));
check('SORT_ALIASES', () => assert.deepEqual(plain(shared.SORT_ALIASES), plain(c.SORT_ALIASES)));
check('NOTIFICATION_TYPES', () => assert.deepEqual([...shared.NOTIFICATION_TYPES], c.NOTIFICATION_TYPES));
check('SHIPPING_METHODS', () => assert.deepEqual(plain(shared.SHIPPING_METHODS), plain(c.SHIPPING_METHODS)));
check('CURRENCY', () => assert.equal(shared.CURRENCY, c.CURRENCY));
check('VOICE_INTENTS', () => assert.deepEqual([...shared.VOICE_INTENTS], INTENTS));
check('FILTER_KEYS', () => assert.deepEqual([...shared.FILTER_KEYS], FILTER_KEYS));
check('NAVIGATION_TARGETS', () => assert.deepEqual(
  plain(shared.NAVIGATION_TARGETS),
  Object.fromEntries(Object.entries(TARGETS).map(([k, v]) => [k, { route: v.route, screen: v.screen }])),
));
check('RETURN_REASONS', () => assert.deepEqual([...shared.RETURN_REASONS], validators.checkout.returnReq.shape.reason.options));
check('VOICE_EXECUTABLE_ACTIONS', () => assert.deepEqual([...shared.VOICE_EXECUTABLE_ACTIONS], validators.voice.execute.shape.action.options));
check('formatINR', () => assert.equal(shared.formatINR(129900), '₹1,299'));

let failed = 0;
for (const [name, fn] of checks) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}\n${err.message}`);
  }
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
