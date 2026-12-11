'use strict';
/**
 * Zero-install local development: starts a real `mongod` (downloaded by mongodb-memory-server)
 * with a PERSISTENT data directory (backend/.data/db), seeds it on first run, then starts the API.
 * Use this when MongoDB/Docker are not installed. Production must use a real MongoDB (Atlas or self-hosted).
 *   npm run dev:memory
 */
const path = require('path');
const fs = require('fs');

(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const dbPath = path.resolve(__dirname, '../.data/db');
  fs.mkdirSync(dbPath, { recursive: true });
  const mongod = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger', port: Number(process.env.MONGO_PORT || 27018) } });
  const uri = mongod.getUri('shopsphere');
  process.env.MONGODB_URI = uri;
  // eslint-disable-next-line no-console
  console.log(`[dev] MongoDB running at ${uri} (data: ${dbPath})`);

  const { connectDB, disconnectDB } = require('../src/config/db');
  const Product = require('../src/models/Product');
  await connectDB(uri);
  if ((await Product.estimatedDocumentCount()) < 1000) {
    // eslint-disable-next-line no-console
    console.log('[dev] Empty database — seeding catalog (first run takes ~1 minute)…');
    await require('../src/seeders/seedAll')();
  }
  await disconnectDB();
  const { main } = require('../server');
  const server = await main({ mongoUri: uri });
  const stop = async () => { server.close(); await mongod.stop({ doCleanup: false }); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => {
  // eslint-disable-next-line no-console
  console.error('[dev] failed to start', e);
  process.exit(1);
});
