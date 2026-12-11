'use strict';
const env = require('../config/env');
const { connectDB, disconnectDB, mongoose } = require('../config/db');

/** Runs a seeder as a standalone CLI (connects, runs, disconnects) or returns it for composition. */
function cli(name, fn, callerModule) {
  if (require.main !== callerModule) return;
  (async () => {
    const started = Date.now();
    try {
      await connectDB();
      const result = await fn();
      // eslint-disable-next-line no-console
      console.log(`[seed:${name}] done in ${Date.now() - started}ms`, result ?? '');
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[seed:${name}] failed:`, err);
      await disconnectDB().catch(() => {});
      process.exit(1);
    }
  })();
}

/** Destructive reset guard: only with --reset AND --yes (or SEED_CONFIRM_RESET=true), never in production. */
function assertResetAllowed(argv = process.argv) {
  const wantsReset = argv.includes('--reset');
  if (!wantsReset) return false;
  if (env.isProd) throw new Error('Refusing to reset data in production');
  const confirmed = argv.includes('--yes') || process.env.SEED_CONFIRM_RESET === 'true';
  if (!confirmed) throw new Error('Reset requested without confirmation. Re-run with --reset --yes to DELETE all seeded collections.');
  return true;
}

async function resetCollections() {
  const names = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
  for (const n of names) {
    // eslint-disable-next-line no-await-in-loop
    await mongoose.connection.db.collection(n).deleteMany({});
  }
  return names.length;
}

module.exports = { cli, assertResetAllowed, resetCollections };
