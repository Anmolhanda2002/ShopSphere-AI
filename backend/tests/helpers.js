'use strict';
const request = require('supertest');
const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const notificationService = require('../src/services/notificationService');
const { allIdle } = require('../src/queues/queueFactory');

let app;
let registered = false;

async function setup() {
  await connectDB(process.env.MONGODB_URI);
  if (!registered) { notificationService.registerListeners(); registered = true; }
  app = createApp();
  return app;
}

async function teardown() {
  await allIdle();
  await disconnectDB();
}

const api = () => request(app);

let counter = 0;
async function registerCustomer(prefix = 'user') {
  counter += 1;
  const email = `${prefix}.${Date.now()}.${counter}@test.local`;
  const res = await api().post('/api/v1/auth/register').send({ name: 'Test User', email, password: 'Passw0rd!x', client: 'mobile' });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { email, token: res.body.data.accessToken, refreshToken: res.body.data.refreshToken, user: res.body.data.user };
}

async function login(email, password) {
  const res = await api().post('/api/v1/auth/login').send({ email, password, client: 'mobile' });
  return res.body.data;
}

async function staffToken(email = 'admin@shopsphere.local', password = 'Admin@12345') {
  const res = await api().post('/api/v1/auth/admin/login').send({ email, password, client: 'mobile' });
  if (res.status !== 200) throw new Error(`staff login failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

const auth = (t) => ({ Authorization: `Bearer ${t}` });
const ADDRESS = { fullName: 'Test User', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' };

/** A product that has a variant with plenty of stock. */
async function stockedProduct(filter = {}) {
  const Product = require('../src/models/Product');
  const p = await Product.findOne({ status: 'active', deletedAt: null, 'variants.stock': { $gte: 10 }, ...filter }).lean();
  const v = p.variants.find((x) => x.stock >= 10);
  return { product: p, variant: v };
}

module.exports = { setup, teardown, api, registerCustomer, login, staffToken, auth, ADDRESS, stockedProduct };
