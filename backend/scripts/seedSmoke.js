'use strict';
/** Runs the full seed twice (repeatability) against a throwaway in-memory MongoDB and verifies the catalog. */
process.env.NODE_ENV = 'test';
(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const m = await MongoMemoryServer.create();
  const { connectDB, disconnectDB } = require('../src/config/db');
  await connectDB(m.getUri('seedsmoke'));
  let t = Date.now();
  await require('../src/seeders/seedAll')({ log: (...a) => console.log(...a) }); // eslint-disable-line no-console
  console.log('first run ms', Date.now() - t); // eslint-disable-line no-console
  t = Date.now();
  await require('../src/seeders/seedAll')({ log: () => {} });
  console.log('second run (repeatable) ms', Date.now() - t); // eslint-disable-line no-console
  const v = await require('./verifyCatalog')();
  console.log('verify', v.ok, JSON.stringify(v.report)); // eslint-disable-line no-console
  const img = await require('./validateImages')();
  console.log('images', JSON.stringify(img)); // eslint-disable-line no-console
  const KD = require('../src/models/KnowledgeDocument');
  const KC = require('../src/models/KnowledgeChunk');
  console.log('knowledge indexed docs', await KD.countDocuments({ status: 'indexed' }), 'chunks', await KC.countDocuments()); // eslint-disable-line no-console
  await disconnectDB();
  await m.stop();
  process.exit(v.ok && !img.broken ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); }); // eslint-disable-line no-console
