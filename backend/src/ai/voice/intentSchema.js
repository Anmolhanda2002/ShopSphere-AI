'use strict';
const { z } = require('zod');
const { TARGETS } = require('./navigation');

/** Allowlisted intents/actions. Anything else is rejected before execution. */
const INTENTS = [
  'NAVIGATE', 'SEARCH_PRODUCTS', 'APPLY_FILTERS', 'REMOVE_FILTERS', 'CLEAR_FILTERS', 'SORT_PRODUCTS',
  'ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'ADD_TO_WISHLIST', 'SHOW_SIMILAR', 'COMPARE_PRODUCTS',
  'PRODUCT_DETAILS', 'GET_CART', 'GET_ORDER_STATUS', 'LIST_ORDERS', 'RETURN_ELIGIBILITY', 'CHECKOUT', 'HUMAN_SUPPORT',
  'KNOWLEDGE_QUESTION', 'GREETING', 'HELP', 'CONFIRM', 'CANCEL', 'UNKNOWN',
];

const SORTS = ['popularity', 'newest', 'price_asc', 'price_desc', 'rating', 'discount', 'bestselling', 'relevance'];
const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);
const shortStr = z.string().min(1).max(40);

const filtersSchema = z.object({
  q: z.string().max(200).optional(),
  category: slug.optional(),
  subcategory: slug.optional(),
  brand: z.array(slug).max(10).optional(),
  color: z.array(shortStr).max(10).optional(),
  size: z.array(z.string().min(1).max(10)).max(10).optional(),
  material: z.array(shortStr).max(5).optional(),
  gender: z.enum(['men', 'women', 'kids', 'unisex']).optional(),
  minPrice: z.number().nonnegative().max(10000000).optional(),
  maxPrice: z.number().positive().max(10000000).optional(),
  minRating: z.number().min(0).max(5).optional(),
  minDiscount: z.number().min(0).max(90).optional(),
  inStock: z.boolean().optional(),
  sort: z.enum(SORTS).optional(),
  attrs: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,30}$/), z.array(z.string().max(40)).max(5)).optional(),
}).strict();

const REMOVABLE = ['q', 'category', 'subcategory', 'brand', 'color', 'size', 'material', 'gender', 'price', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock', 'sort', 'attrs'];

const actionSchema = z.object({
  intent: z.enum(INTENTS),
  entities: z.record(z.string(), z.any()).default({}),
  filters: filtersSchema.optional(), // full resulting filter state (after merge)
  filterPatch: filtersSchema.optional(), // only what this utterance changed
  removeFilters: z.array(z.enum(REMOVABLE)).max(15).optional(),
  removeValues: z.array(z.object({ key: z.enum(['brand', 'color', 'size', 'material']), value: z.string().max(40) })).max(10).optional(),
  navigation: z.object({ target: z.enum(Object.keys(TARGETS)), params: z.record(z.string(), z.string().max(120)).optional() }).optional(),
  product: z.object({ ref: z.enum(['focused', 'index', 'id', 'cart_item']), index: z.number().int().min(0).max(49).optional(), id: z.string().regex(/^[a-f0-9]{24}$/).optional() }).optional(),
  products: z.array(z.object({ ref: z.enum(['focused', 'index', 'id']), index: z.number().int().min(0).max(49).optional(), id: z.string().regex(/^[a-f0-9]{24}$/).optional() })).max(4).optional(),
  quantity: z.number().int().min(1).max(10).optional(),
  variant: z.object({ size: z.string().max(10).optional(), color: z.string().max(40).optional(), sku: z.string().max(60).optional() }).optional(),
  orderNumber: z.string().regex(/^[A-Z0-9]{6,24}$/).optional(),
  question: z.string().max(500).optional(),
  requiresConfirmation: z.boolean().default(false),
  confidence: z.number().min(0).max(1).default(0.5),
}).strict();

/** Risk classes from the spec: read-only, low-risk, sensitive (requires explicit confirmation). */
const RISK = {
  NAVIGATE: 'read', SEARCH_PRODUCTS: 'read', APPLY_FILTERS: 'read', REMOVE_FILTERS: 'read', CLEAR_FILTERS: 'read', SORT_PRODUCTS: 'read',
  SHOW_SIMILAR: 'read', COMPARE_PRODUCTS: 'read', PRODUCT_DETAILS: 'read', GET_CART: 'read', GET_ORDER_STATUS: 'read', LIST_ORDERS: 'read',
  RETURN_ELIGIBILITY: 'read', KNOWLEDGE_QUESTION: 'read', GREETING: 'read', HELP: 'read', HUMAN_SUPPORT: 'low', CONFIRM: 'read', CANCEL: 'read', UNKNOWN: 'read',
  ADD_TO_CART: 'low', ADD_TO_WISHLIST: 'low', UPDATE_CART_QUANTITY: 'low',
  REMOVE_FROM_CART: 'sensitive', CHECKOUT: 'sensitive',
};

module.exports = { INTENTS, SORTS, filtersSchema, actionSchema, RISK, REMOVABLE };
