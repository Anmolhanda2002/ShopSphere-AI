'use strict';
const Role = require('../models/Role');
const { ROLE_DEFINITIONS, ALL_PERMISSIONS } = require('../constants');
const ApiError = require('../utils/ApiError');

const CACHE_TTL = 60 * 1000;
const cache = new Map();

/** Permissions for a role key, from the Role collection (admin-editable), falling back to built-in definitions. */
async function getPermissions(roleKey) {
  const hit = cache.get(roleKey);
  if (hit && hit.expires > Date.now()) return hit.permissions;
  const role = await Role.findOne({ key: roleKey }).lean();
  const permissions = role ? role.permissions : (ROLE_DEFINITIONS[roleKey]?.permissions || []);
  cache.set(roleKey, { permissions, expires: Date.now() + CACHE_TTL });
  return permissions;
}

function invalidate(roleKey) {
  if (roleKey) cache.delete(roleKey); else cache.clear();
}

async function listRoles() {
  return Role.find().sort({ key: 1 }).lean();
}

async function updateRolePermissions(key, permissions) {
  if (key === 'super_admin') throw ApiError.badRequest('Super Admin permissions cannot be modified');
  const unknown = permissions.filter((p) => !ALL_PERMISSIONS.includes(p));
  if (unknown.length) throw ApiError.badRequest(`Unknown permissions: ${unknown.join(', ')}`);
  const role = await Role.findOneAndUpdate({ key }, { permissions }, { returnDocument: 'after' });
  if (!role) throw ApiError.notFound('Role not found');
  invalidate(key);
  return role;
}

module.exports = { getPermissions, invalidate, listRoles, updateRolePermissions };
