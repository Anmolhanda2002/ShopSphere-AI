'use strict';
const http = require('http');
const env = require('./src/config/env');
const logger = require('./src/config/logger');
const { connectDB, disconnectDB } = require('./src/config/db');
const { closeRedis } = require('./src/config/redis');
const { createApp } = require('./src/app');
const { initSockets } = require('./src/sockets');
const notificationService = require('./src/services/notificationService');
const scheduler = require('./src/jobs/scheduler');
const { closeAll } = require('./src/queues/queueFactory');

async function main(options = {}) {
  await connectDB(options.mongoUri);
  const app = createApp();
  const server = http.createServer(app);
  server.requestTimeout = 60000;
  server.headersTimeout = 65000;
  initSockets(server);
  notificationService.registerListeners();
  scheduler.start();

  await new Promise((resolve) => server.listen(options.port ?? env.PORT, resolve));
  logger.info(`ShopSphere API listening on :${server.address().port} (${env.NODE_ENV}) — docs at /api/docs`);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');
    scheduler.stop();
    server.close(async () => {
      await closeAll().catch(() => {});
      await closeRedis();
      await disconnectDB();
      logger.info('Shutdown complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 15000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => logger.error({ err: err?.message, stack: err?.stack }, 'Unhandled rejection'));
  return server;
}

if (require.main === module) {
  main().catch((err) => {
    logger.fatal({ err: err.message }, 'Failed to start');
    process.exit(1);
  });
}

module.exports = { main };
