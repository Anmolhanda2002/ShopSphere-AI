'use strict';
const { getRedis } = require('../config/redis');
const logger = require('../config/logger');

/**
 * Read-through cache. Uses Redis when REDIS_URL is configured, otherwise a bounded in-process
 * TTL map (fine for a single instance / development). Never the source of truth.
 */
const memory = new Map();
const MAX_MEMORY_KEYS = 2000;
const PREFIX = 'ss:';

async function get(key) {
  const redis = getRedis();
  if (redis) {
    try {
      const v = await redis.get(PREFIX + key);
      return v ? JSON.parse(v) : null;
    } catch (e) { logger.warn({ err: e.message }, 'cache get failed'); return null; }
  }
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) { memory.delete(key); return null; }
  return hit.value;
}

async function set(key, value, ttlSeconds = 60) {
  const redis = getRedis();
  if (redis) {
    try { await redis.set(PREFIX + key, JSON.stringify(value), 'EX', ttlSeconds); } catch (e) { logger.warn({ err: e.message }, 'cache set failed'); }
    return;
  }
  if (memory.size >= MAX_MEMORY_KEYS) memory.delete(memory.keys().next().value);
  memory.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
}

/** Delete all keys with a prefix (cache invalidation on writes). */
async function delPrefix(prefix) {
  const redis = getRedis();
  if (redis) {
    try {
      let cursor = '0';
      do {
        // eslint-disable-next-line no-await-in-loop
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}${prefix}*`, 'COUNT', 200);
        cursor = next;
        // eslint-disable-next-line no-await-in-loop
        if (keys.length) await redis.del(...keys);
      } while (cursor !== '0');
    } catch (e) { logger.warn({ err: e.message }, 'cache invalidation failed'); }
    return;
  }
  for (const k of memory.keys()) if (k.startsWith(prefix)) memory.delete(k);
}

async function wrap(key, ttlSeconds, fn) {
  const cached = await get(key);
  if (cached !== null) return cached;
  const value = await fn();
  await set(key, value, ttlSeconds);
  return value;
}

function clearMemory() { memory.clear(); }

module.exports = { get, set, delPrefix, wrap, clearMemory };
