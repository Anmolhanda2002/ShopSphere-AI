'use strict';
const env = require('./env');
const logger = require('./logger');

let client = null;

/** Shared ioredis client, or null when REDIS_URL is not configured (in-process fallbacks are used then). */
function getRedis() {
  if (!env.REDIS_URL) return null;
  if (client) return client;
  const IORedis = require('ioredis');
  client = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: true });
  client.on('error', (err) => logger.error({ err: err.message }, 'Redis error'));
  client.on('ready', () => logger.info('Redis connected'));
  return client;
}

function createRedisConnection() {
  if (!env.REDIS_URL) return null;
  const IORedis = require('ioredis');
  return new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

async function closeRedis() {
  if (client) {
    await client.quit().catch(() => {});
    client = null;
  }
}

module.exports = { getRedis, createRedisConnection, closeRedis };
