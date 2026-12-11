'use strict';
const env = require('../config/env');
const logger = require('../config/logger');
const { createRedisConnection } = require('../config/redis');

/**
 * Queue abstraction.
 * - With REDIS_URL: BullMQ Queue + Worker (durable, retries with exponential backoff, multi-instance).
 * - Without Redis: an in-process queue with the same API, retries and backoff. Jobs are NOT durable
 *   across restarts in this mode — documented as development-only in docs/DEPLOYMENT.md.
 */
const registry = new Map();

class InMemoryQueue {
  constructor(name, processor, { attempts = 3, backoffMs = 1000, concurrency = 2 } = {}) {
    this.name = name;
    this.processor = processor;
    this.attempts = attempts;
    this.backoffMs = backoffMs;
    this.concurrency = concurrency;
    this.pending = [];
    this.running = 0;
    this.stats = { completed: 0, failed: 0, retried: 0 };
    this.failedJobs = [];
    this.idle = [];
  }

  async add(jobName, data, opts = {}) {
    const job = { id: `${this.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: jobName, data, attemptsMade: 0, maxAttempts: opts.attempts || this.attempts };
    const delay = opts.delay || 0;
    if (delay > 0) setTimeout(() => this.enqueue(job), delay).unref?.();
    else this.enqueue(job);
    return { id: job.id };
  }

  enqueue(job) { this.pending.push(job); setImmediate(() => this.drain()); }

  async drain() {
    while (this.running < this.concurrency && this.pending.length) {
      const job = this.pending.shift();
      this.running += 1;
      this.run(job).finally(() => {
        this.running -= 1;
        if (!this.running && !this.pending.length) { this.idle.forEach((r) => r()); this.idle = []; }
        setImmediate(() => this.drain());
      });
    }
  }

  async run(job) {
    try {
      job.attemptsMade += 1;
      await this.processor(job);
      this.stats.completed += 1;
    } catch (err) {
      if (job.attemptsMade < job.maxAttempts) {
        this.stats.retried += 1;
        const wait = env.isTest ? 5 : this.backoffMs * 2 ** (job.attemptsMade - 1);
        setTimeout(() => this.enqueue(job), wait).unref?.();
      } else {
        this.stats.failed += 1;
        this.failedJobs.unshift({ id: job.id, name: job.name, data: job.data, error: err.message, failedAt: new Date() });
        this.failedJobs = this.failedJobs.slice(0, 100);
        logger.error({ queue: this.name, job: job.name, err: err.message }, 'Job failed permanently');
      }
    }
  }

  /** Resolves when the queue has no pending or running jobs (used by tests and graceful shutdown). */
  whenIdle() {
    if (!this.running && !this.pending.length) return Promise.resolve();
    return new Promise((r) => this.idle.push(r));
  }

  async getStats() { return { mode: 'in-memory', waiting: this.pending.length, active: this.running, ...this.stats, failedJobs: this.failedJobs.slice(0, 20) }; }

  async close() { this.pending = []; }
}

class BullQueue {
  constructor(name, processor, { attempts = 3, backoffMs = 1000, concurrency = 2 } = {}) {
    const { Queue, Worker } = require('bullmq');
    this.name = name;
    this.queue = new Queue(name, { connection: createRedisConnection(), defaultJobOptions: { attempts, backoff: { type: 'exponential', delay: backoffMs }, removeOnComplete: 500, removeOnFail: 1000 } });
    this.worker = new Worker(name, processor, { connection: createRedisConnection(), concurrency });
    this.worker.on('failed', (job, err) => logger.error({ queue: name, job: job?.name, attempts: job?.attemptsMade, err: err.message }, 'Job failed'));
  }

  add(jobName, data, opts = {}) { return this.queue.add(jobName, data, opts); }

  async getStats() {
    const counts = await this.queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
    const failed = await this.queue.getFailed(0, 19);
    return { mode: 'bullmq', ...counts, failedJobs: failed.map((j) => ({ id: j.id, name: j.name, data: j.data, error: j.failedReason, failedAt: new Date(j.finishedOn || Date.now()) })) };
  }

  whenIdle() { return Promise.resolve(); }

  async close() { await this.worker.close(); await this.queue.close(); }
}

function createQueue(name, processor, opts) {
  if (registry.has(name)) return registry.get(name);
  const q = env.REDIS_URL ? new BullQueue(name, processor, opts) : new InMemoryQueue(name, processor, opts);
  registry.set(name, q);
  return q;
}

const getQueue = (name) => registry.get(name);
const allQueues = () => [...registry.values()];
async function closeAll() { await Promise.all(allQueues().map((q) => q.close())); }
async function allIdle() { await Promise.all(allQueues().map((q) => q.whenIdle())); }

module.exports = { createQueue, getQueue, allQueues, closeAll, allIdle };
