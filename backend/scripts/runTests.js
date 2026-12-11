'use strict';
/**
 * npm test — starts a throwaway MongoDB, seeds the real 1,000+ product catalog once, then runs the
 * suites with Node's built-in test runner (Jest's VM sandbox is incompatible with the MongoDB 7 driver).
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

(async () => {
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'silent';
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('shopsphere_test');
  const { connectDB, disconnectDB } = require('../src/config/db');
  await connectDB(uri);
  const t = Date.now();
  await require('../src/seeders/seedAll')({ log: () => {} });
  await disconnectDB();
  console.log(`[test] seeded catalog in ${Date.now() - t}ms`); // eslint-disable-line no-console
  const dir = path.resolve(__dirname, '../tests');
  const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f));
  const child = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-force-exit', '--test-timeout=120000', '--test-reporter=spec', ...files], {
    stdio: 'inherit', env: { ...process.env, MONGODB_URI: uri, NODE_ENV: 'test', PAYMENT_PROVIDER: 'test', AI_PROVIDER: 'none', EMBEDDING_PROVIDER: 'local', LOG_LEVEL: 'silent', NODE_NO_WARNINGS: '1' },
  });
  // Async spawn: a blocked event loop here would stop draining mongod's log pipe and freeze the DB.
  const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)));
  await mongod.stop();
  process.exit(code);
})().catch((e) => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
