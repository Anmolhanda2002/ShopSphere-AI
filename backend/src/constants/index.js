'use strict';

const ORDER_STATUS = Object.freeze({
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  PROCESSING: 'processing',
  PACKED: 'packed',
  SHIPPED: 'shipped',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  RETURN_REQUESTED: 'return_requested',
  RETURNED: 'returned',
  REFUND_INITIATED: 'refund_initiated',
  REFUNDED: 'refunded',
  PAYMENT_FAILED: 'payment_failed',
});

/** Allowed manual (admin) transitions. Payment-driven transitions are performed by the payment service. */
const ORDER_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'cancelled', 'payment_failed'],
  confirmed: ['processing', 'cancelled'],
  processing: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: ['return_requested'],
  return_requested: ['returned', 'delivered'],
  returned: ['refund_initiated'],
  refund_initiated: ['refunded'],
  payment_failed: ['pending', 'cancelled'],
  cancelled: ['refund_initiated'],
  refunded: [],
});

const CUSTOMER_CANCELLABLE = ['pending', 'confirmed', 'processing', 'payment_failed'];
const RETURN_WINDOW_DAYS = 7;

const PAYMENT_STATUS = Object.freeze({
  CREATED: 'created',
  CAPTURED: 'captured',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  PARTIALLY_REFUNDED: 'partially_refunded',
});

const PERMISSIONS = Object.freeze({
  DASHBOARD_READ: 'dashboard:read',
  PRODUCTS_READ: 'products:read',
  PRODUCTS_WRITE: 'products:write',
  PRODUCTS_DELETE: 'products:delete',
  CATEGORIES_WRITE: 'categories:write',
  BRANDS_WRITE: 'brands:write',
  ORDERS_READ: 'orders:read',
  ORDERS_WRITE: 'orders:write',
  ORDERS_REFUND: 'orders:refund',
  INVENTORY_READ: 'inventory:read',
  INVENTORY_WRITE: 'inventory:write',
  CUSTOMERS_READ: 'customers:read',
  CUSTOMERS_WRITE: 'customers:write',
  COUPONS_WRITE: 'coupons:write',
  CONTENT_WRITE: 'content:write',
  REVIEWS_MODERATE: 'reviews:moderate',
  AI_MANAGE: 'ai:manage',
  KNOWLEDGE_MANAGE: 'knowledge:manage',
  SUPPORT_READ: 'support:read',
  SUPPORT_WRITE: 'support:write',
  REPORTS_READ: 'reports:read',
  ROLES_MANAGE: 'roles:manage',
  AUDIT_READ: 'audit:read',
});

const P = PERMISSIONS;
const ALL_PERMISSIONS = Object.values(P);

const ROLE_DEFINITIONS = Object.freeze({
  super_admin: { name: 'Super Admin', permissions: ALL_PERMISSIONS },
  admin: { name: 'Admin', permissions: ALL_PERMISSIONS.filter((p) => p !== P.ROLES_MANAGE) },
  product_manager: { name: 'Product Manager', permissions: [P.DASHBOARD_READ, P.PRODUCTS_READ, P.PRODUCTS_WRITE, P.PRODUCTS_DELETE, P.CATEGORIES_WRITE, P.BRANDS_WRITE, P.INVENTORY_READ, P.REVIEWS_MODERATE] },
  order_manager: { name: 'Order Manager', permissions: [P.DASHBOARD_READ, P.ORDERS_READ, P.ORDERS_WRITE, P.ORDERS_REFUND, P.CUSTOMERS_READ, P.PRODUCTS_READ] },
  inventory_manager: { name: 'Inventory Manager', permissions: [P.DASHBOARD_READ, P.INVENTORY_READ, P.INVENTORY_WRITE, P.PRODUCTS_READ] },
  customer_support: { name: 'Customer Support', permissions: [P.SUPPORT_READ, P.SUPPORT_WRITE, P.ORDERS_READ, P.CUSTOMERS_READ, P.PRODUCTS_READ] },
  marketing_manager: { name: 'Marketing Manager', permissions: [P.DASHBOARD_READ, P.COUPONS_WRITE, P.CONTENT_WRITE, P.PRODUCTS_READ, P.REPORTS_READ] },
  content_manager: { name: 'Content Manager', permissions: [P.CONTENT_WRITE, P.PRODUCTS_READ, P.KNOWLEDGE_MANAGE, P.REVIEWS_MODERATE] },
  analyst: { name: 'Analyst', permissions: [P.DASHBOARD_READ, P.REPORTS_READ, P.PRODUCTS_READ, P.ORDERS_READ, P.INVENTORY_READ] },
  customer: { name: 'Customer', permissions: [] },
});

const STAFF_ROLES = Object.keys(ROLE_DEFINITIONS).filter((r) => r !== 'customer');

const SORT_OPTIONS = Object.freeze({
  popularity: { salesCount: -1, 'rating.average': -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: 1 },
  rating: { 'rating.average': -1, 'rating.count': -1, _id: 1 },
  discount: { discountPercent: -1, _id: 1 },
  bestselling: { salesCount: -1, _id: 1 },
});
/** Aliases accepted from URLs and voice (spec uses both styles). */
const SORT_ALIASES = Object.freeze({
  'price-low-to-high': 'price_asc',
  'price-high-to-low': 'price_desc',
  popular: 'popularity',
  'top-rated': 'rating',
  latest: 'newest',
  'best-selling': 'bestselling',
});

const NOTIFICATION_TYPES = Object.freeze([
  'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'payment_success', 'payment_failed',
  'return_approved', 'return_rejected', 'refund_initiated', 'refunded', 'back_in_stock', 'price_drop', 'new_offer',
  'support_reply', 'system',
]);

const SHIPPING_METHODS = Object.freeze({
  standard: { id: 'standard', label: 'Standard Delivery', fee: 4900, freeAbove: 49900, minDays: 4, maxDays: 7 },
  express: { id: 'express', label: 'Express Delivery', fee: 9900, freeAbove: null, minDays: 1, maxDays: 3 },
});

const CURRENCY = 'INR';

module.exports = {
  ORDER_STATUS, ORDER_TRANSITIONS, CUSTOMER_CANCELLABLE, RETURN_WINDOW_DAYS, PAYMENT_STATUS, PERMISSIONS, ALL_PERMISSIONS,
  ROLE_DEFINITIONS, STAFF_ROLES, SORT_OPTIONS, SORT_ALIASES, NOTIFICATION_TYPES, SHIPPING_METHODS, CURRENCY,
};
