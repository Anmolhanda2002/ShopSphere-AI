'use strict';
const env = require('../config/env');
const logger = require('../config/logger');
const { createQueue } = require('../queues/queueFactory');
const productService = require('../services/productService');
const promotionService = require('../services/promotionService');
const orderService = require('../services/orderService');
const inventoryService = require('../services/inventoryService');
const notificationService = require('../services/notificationService');
const analyticsService = require('../services/analyticsService');
const Inventory = require('../models/Inventory');
const User = require('../models/User');
const { emitToStaff } = require('../sockets/io');
const { sendEmail } = require('../integrations/email/emailService');

/** Low-stock alerting: staff with inventory permission get an in-app notification + socket event (24h de-dup per SKU). */
async function lowStockAlerts() {
  const { low, out } = await inventoryService.findLowStock();
  const all = [...out, ...low];
  if (!all.length) return 0;
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const recent = new Set((await Inventory.find({ variantSku: { $in: all.map((i) => i.variantSku) }, lowStockAlertedAt: { $gte: since } }).select('variantSku').lean()).map((i) => i.variantSku));
  const fresh = all.filter((i) => !recent.has(i.variantSku));
  if (!fresh.length) return 0;
  await Inventory.bulkWrite(fresh.map((i) => ({ updateOne: { filter: { variantSku: i.variantSku, warehouse: i.warehouse || 'MAIN-BLR' }, update: { $set: { lowStockAlertedAt: new Date(), product: i.productId, variantSku: i.variantSku } }, upsert: true } })));
  emitToStaff('inventory:low-stock', { count: fresh.length, items: fresh.slice(0, 20) });
  const staff = await User.find({ role: { $in: ['super_admin', 'admin', 'inventory_manager'] }, status: 'active' }).select('_id').lean();
  const outCount = fresh.filter((i) => i.stock === 0).length;
  for (const s of staff) {
    // eslint-disable-next-line no-await-in-loop
    await notificationService.notify(s._id, { type: 'system', title: 'Inventory alert', body: `${outCount} variant(s) out of stock and ${fresh.length - outCount} running low.`, link: '/inventory?status=low', channels: ['inApp', 'email'] });
  }
  return fresh.length;
}

async function processMaintenance(job) {
  switch (job.name) {
    case 'publish-scheduled': return productService.publishScheduled();
    case 'promotions': return promotionService.activateDue();
    case 'expire-unpaid-orders': return orderService.expireUnpaidOrders(30);
    case 'low-stock-alerts': return lowStockAlerts();
    default: return null;
  }
}

/** Report generation: builds the CSV in the background and emails it to the requesting staff member. */
async function processReport(job) {
  const { userId, range, from, to } = job.data;
  const user = await User.findById(userId).select('email name').lean();
  if (!user) return;
  const csv = await analyticsService.salesReportCsv({ range, from, to });
  await sendEmail({ to: user.email, subject: 'Your ShopSphere sales report', title: 'Sales report ready', lines: [`Range: ${range || 'custom'}`, `Rows: ${csv.split('\n').length - 2}`, 'The CSV is included below.', csv.slice(0, 20000)] });
}

let timers = [];
let maintenanceQueue;
let reportQueue;

function start() {
  maintenanceQueue = createQueue('maintenance', processMaintenance, { attempts: 2, backoffMs: 5000, concurrency: 1 });
  reportQueue = createQueue('reports', processReport, { attempts: 3, backoffMs: 10000 });
  const schedule = [
    ['publish-scheduled', 60 * 1000],
    ['promotions', 60 * 1000],
    ['expire-unpaid-orders', 5 * 60 * 1000],
    ['low-stock-alerts', 30 * 60 * 1000],
  ];
  if (env.REDIS_URL) {
    // Repeatable jobs: exactly one schedule across all instances.
    for (const [name, every] of schedule) maintenanceQueue.queue.upsertJobScheduler(name, { every }, { name, data: {} }).catch((e) => logger.error({ err: e.message }, 'scheduler'));
  } else {
    for (const [name, every] of schedule) timers.push(setInterval(() => maintenanceQueue.add(name, {}), every));
  }
  logger.info({ mode: env.REDIS_URL ? 'bullmq' : 'in-process' }, 'Background scheduler started');
}

function stop() {
  timers.forEach(clearInterval);
  timers = [];
}

const queueReport = (data) => (reportQueue || createQueue('reports', processReport)).add('sales-report', data);

module.exports = { start, stop, lowStockAlerts, processMaintenance, queueReport };
