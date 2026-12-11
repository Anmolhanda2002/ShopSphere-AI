/**
 * ShopSphere AI — shared domain constants (ES module, no dependencies).
 *
 * Source of truth is the backend:
 *   backend/src/constants/index.js         (order/payment statuses, permissions, roles, sorts, shipping)
 *   backend/src/ai/voice/intentSchema.js   (voice/assistant intents)
 *   backend/src/ai/voice/navigation.js     (allowlisted navigation targets, filter keys)
 *   backend/src/validators/index.js        (return reasons)
 *   backend/src/utils/ApiError.js          (error codes)
 * `npm test` in this folder verifies these values still match the backend.
 *
 * Money: every price/amount in the API is an integer in paise (1 INR = 100 paise).
 * Price *filters* (minPrice/maxPrice query params) are in rupees.
 */

const freeze = (o) => Object.freeze(o);

// ---------------------------------------------------------------- orders
export const ORDER_STATUS = freeze({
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

export const ORDER_STATUS_LABELS = freeze({
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  return_requested: 'Return requested',
  returned: 'Returned',
  refund_initiated: 'Refund initiated',
  refunded: 'Refunded',
  payment_failed: 'Payment failed',
});

/** Allowed manual (admin) status transitions — the backend enforces these. */
export const ORDER_TRANSITIONS = freeze({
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

/** Statuses in which a customer may still cancel their own order. */
export const CUSTOMER_CANCELLABLE = freeze(['pending', 'confirmed', 'processing', 'payment_failed']);
export const RETURN_WINDOW_DAYS = 7;
export const RETURN_REASONS = freeze(['damaged', 'wrong_item', 'size_issue', 'quality', 'not_as_described', 'changed_mind', 'other']);

/** Order.paymentStatus values. */
export const ORDER_PAYMENT_STATUS = freeze(['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cod_pending']);
export const PAYMENT_METHODS = freeze(['online', 'cod']);

/** Payment document status values. */
export const PAYMENT_STATUS = freeze({
  CREATED: 'created',
  CAPTURED: 'captured',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  PARTIALLY_REFUNDED: 'partially_refunded',
});

// ---------------------------------------------------------------- catalog
/** Sort keys accepted by GET /products (`sort` param). `relevance` is used automatically for text queries. */
export const SORT_OPTIONS = freeze([
  { value: 'popularity', label: 'Popularity' },
  { value: 'newest', label: 'Newest first' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'rating', label: 'Customer rating' },
  { value: 'discount', label: 'Discount' },
  { value: 'bestselling', label: 'Best selling' },
]);
export const SORT_KEYS = freeze(SORT_OPTIONS.map((s) => s.value));

/** URL / voice aliases the backend also accepts for `sort`. */
export const SORT_ALIASES = freeze({
  'price-low-to-high': 'price_asc',
  'price-high-to-low': 'price_desc',
  popular: 'popularity',
  'top-rated': 'rating',
  latest: 'newest',
  'best-selling': 'bestselling',
});

/** Canonical product-listing filter query params (arrays are comma-joined; attributes use attr_<key>). */
export const FILTER_KEYS = freeze(['q', 'category', 'subcategory', 'brand', 'color', 'size', 'material', 'gender', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock', 'sort']);

export const SHIPPING_METHODS = freeze({
  standard: freeze({ id: 'standard', label: 'Standard Delivery', fee: 4900, freeAbove: 49900, minDays: 4, maxDays: 7 }),
  express: freeze({ id: 'express', label: 'Express Delivery', fee: 9900, freeAbove: null, minDays: 1, maxDays: 3 }),
});

export const CURRENCY = 'INR';

// ---------------------------------------------------------------- access control
export const PERMISSIONS = freeze({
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

/** Role keys and display names. Default permissions per role live in the backend (Role collection is editable). */
export const ROLES = freeze({
  super_admin: 'Super Admin',
  admin: 'Admin',
  product_manager: 'Product Manager',
  order_manager: 'Order Manager',
  inventory_manager: 'Inventory Manager',
  customer_support: 'Customer Support',
  marketing_manager: 'Marketing Manager',
  content_manager: 'Content Manager',
  analyst: 'Analyst',
  customer: 'Customer',
});
export const STAFF_ROLES = freeze(Object.keys(ROLES).filter((r) => r !== 'customer'));

// ---------------------------------------------------------------- notifications & realtime
export const NOTIFICATION_TYPES = freeze([
  'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'payment_success', 'payment_failed',
  'return_approved', 'return_rejected', 'refund_initiated', 'refunded', 'back_in_stock', 'price_drop', 'new_offer',
  'support_reply', 'system',
]);

/** Socket.IO events. Clients connect with `auth: { token: <accessToken> }`. */
export const SOCKET_EVENTS = freeze({
  // client -> server (with ack callbacks); typing/message/read are also broadcast to the conversation room
  SUPPORT_JOIN: 'support:join',
  SUPPORT_LEAVE: 'support:leave',
  SUPPORT_TYPING: 'support:typing',
  SUPPORT_MESSAGE: 'support:message',
  SUPPORT_READ: 'support:read',
  // server -> client
  NOTIFICATION_NEW: 'notification:new',
  ORDER_UPDATED: 'order:updated',
  SUPPORT_CONVERSATION: 'support:conversation',
  SUPPORT_STATUS: 'support:status',
  PRESENCE_UPDATE: 'presence:update',
  INVENTORY_LOW_STOCK: 'inventory:low-stock',
});

// ---------------------------------------------------------------- AI & voice
/** Allowlisted assistant/voice intents (backend validates every action against this list). */
export const VOICE_INTENTS = freeze([
  'NAVIGATE', 'SEARCH_PRODUCTS', 'APPLY_FILTERS', 'REMOVE_FILTERS', 'CLEAR_FILTERS', 'SORT_PRODUCTS',
  'ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'ADD_TO_WISHLIST', 'SHOW_SIMILAR', 'COMPARE_PRODUCTS',
  'PRODUCT_DETAILS', 'GET_CART', 'GET_ORDER_STATUS', 'LIST_ORDERS', 'RETURN_ELIGIBILITY', 'CHECKOUT', 'HUMAN_SUPPORT',
  'KNOWLEDGE_QUESTION', 'GREETING', 'HELP', 'CONFIRM', 'CANCEL', 'UNKNOWN',
]);

/** Actions accepted by POST /voice/execute. REMOVE_FROM_CART and CHECKOUT need `confirmed: true`. */
export const VOICE_EXECUTABLE_ACTIONS = freeze(['ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'ADD_TO_WISHLIST', 'CHECKOUT']);
export const VOICE_SENSITIVE_ACTIONS = freeze(['REMOVE_FROM_CART', 'CHECKOUT']);

/** Allowlisted navigation targets: `route` for the web app, `screen` for the Expo Router app. */
export const NAVIGATION_TARGETS = freeze({
  home: { route: '/', screen: '/(tabs)' },
  'product-listing': { route: '/products', screen: '/products' },
  product: { route: '/products/:slug', screen: '/product/:slug' },
  categories: { route: '/categories', screen: '/(tabs)/categories' },
  cart: { route: '/cart', screen: '/(tabs)/cart' },
  wishlist: { route: '/wishlist', screen: '/wishlist' },
  orders: { route: '/account/orders', screen: '/orders' },
  'order-detail': { route: '/account/orders/:id', screen: '/orders/:id' },
  profile: { route: '/account/profile', screen: '/(tabs)/account' },
  addresses: { route: '/account/addresses', screen: '/addresses' },
  notifications: { route: '/account/notifications', screen: '/notifications' },
  returns: { route: '/account/returns', screen: '/orders' },
  checkout: { route: '/checkout', screen: '/checkout' },
  support: { route: '/support', screen: '/support' },
  login: { route: '/login', screen: '/login' },
  assistant: { route: '/assistant', screen: '/assistant' },
});

// ---------------------------------------------------------------- API
export const API_PREFIX = '/api/v1';

/** `code` values of error responses. */
export const ERROR_CODES = freeze({
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  UNPROCESSABLE: 'UNPROCESSABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  UNAVAILABLE: 'UNAVAILABLE',
  TIMEOUT: 'TIMEOUT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  STT_NOT_CONFIGURED: 'STT_NOT_CONFIGURED',
});

/** Request headers the API understands (all optional). */
export const HEADERS = freeze({
  GUEST_ID: 'X-Guest-Id', // 16-64 chars [a-zA-Z0-9-]: guest cart / guest AI chat identity
  ORDER_TOKEN: 'X-Order-Token', // guest order access token returned when a guest places an order
  IDEMPOTENCY_KEY: 'Idempotency-Key', // POST /orders de-duplication (8-64 chars [\w-])
  CLIENT: 'X-Client', // "mobile" => refresh token returned in the body instead of a cookie
  REQUEST_ID: 'X-Request-Id',
  REQUESTED_WITH: 'X-Requested-With', // "XMLHttpRequest" required for cookie-based /auth/refresh
});

// ---------------------------------------------------------------- helpers
/** Formats an amount in paise as Indian rupees, e.g. 129900 -> "₹1,299". */
export function formatINR(paise, { decimals = false } = {}) {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 })}`;
}
