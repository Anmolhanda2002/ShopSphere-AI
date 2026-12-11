'use strict';
const env = require('../config/env');
const User = require('../models/User');
const Role = require('../models/Role');
const Permission = require('../models/Permission');
const { ROLE_DEFINITIONS, ALL_PERMISSIONS } = require('../constants');

const DEMO_STAFF = [
  ['product_manager', 'Priya Product', 'products@shopsphere.local'],
  ['order_manager', 'Omar Orders', 'orders@shopsphere.local'],
  ['inventory_manager', 'Indira Inventory', 'inventory@shopsphere.local'],
  ['customer_support', 'Sana Support', 'support@shopsphere.local'],
  ['marketing_manager', 'Manav Marketing', 'marketing@shopsphere.local'],
  ['content_manager', 'Chitra Content', 'content@shopsphere.local'],
  ['analyst', 'Arun Analyst', 'analyst@shopsphere.local'],
  ['admin', 'Aditi Admin', 'ops@shopsphere.local'],
];

/** Seeds permissions, roles (non-destructive: existing custom role permissions are kept) and staff accounts. */
async function seedAdmin() {
  await Permission.bulkWrite(ALL_PERMISSIONS.map((key) => {
    const [module, action] = key.split(':');
    return { updateOne: { filter: { key }, update: { $set: { module, action, description: `${action} access to ${module}` } }, upsert: true } };
  }));
  await Role.bulkWrite(Object.entries(ROLE_DEFINITIONS).map(([key, def]) => ({
    updateOne: { filter: { key }, update: { $setOnInsert: { key, permissions: def.permissions }, $set: { name: def.name, isSystem: true } }, upsert: true },
  })));
  // Super admin always gets every permission.
  await Role.updateOne({ key: 'super_admin' }, { permissions: ALL_PERMISSIONS });

  const created = [];
  const ensure = async (role, name, email, password) => {
    const exists = await User.findOne({ email });
    if (exists) return;
    await User.create({ name, email, role, passwordHash: await User.hashPassword(password), emailVerified: true });
    created.push(email);
  };
  await ensure('super_admin', 'Super Admin', env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
  if (!env.isProd) {
    for (const [role, name, email] of DEMO_STAFF) {
      // eslint-disable-next-line no-await-in-loop
      await ensure(role, name, email, 'Staff@12345');
    }
  }
  return { roles: Object.keys(ROLE_DEFINITIONS).length, staffCreated: created.length };
}

module.exports = seedAdmin;
module.exports.DEMO_STAFF = DEMO_STAFF;
require('./seedUtils').cli('admin', seedAdmin, module);
