'use strict';
const mongoose = require('mongoose');
const { z } = require('zod');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const ApiError = require('../../utils/ApiError');
const productSearchService = require('../../services/productSearchService');
const productService = require('../../services/productService');
const recommendationService = require('../../services/recommendationService');
const cartService = require('../../services/cartService');
const wishlistService = require('../../services/wishlistService');
const categoryService = require('../../services/categoryService');
const supportService = require('../../services/supportService');
const { getVocabulary } = require('../../services/catalogVocabulary');
const retrievalService = require('../rag/retrievalService');
const { buildNavigation, TARGETS } = require('../voice/navigation');
const filterState = require('../voice/filterState');
const { SORTS } = require('../voice/intentSchema');

/**
 * Controlled, allowlisted tool system for the AI assistant and voice commands. The LLM never
 * touches UI components or the database directly: it can only call these tools, each of which
 * validates its arguments, checks authentication/ownership, calls the real service layer and
 * returns a structured result.
 */

const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'must be a product id');

function card(p) {
  return {
    id: String(p._id), name: p.name, slug: p.slug, brand: p.brandName, price: p.price, compareAtPrice: p.compareAtPrice,
    discountPercent: p.discountPercent, rating: p.rating?.average || 0, reviewCount: p.rating?.count || 0,
    image: p.images?.[0]?.url, inStock: (p.totalStock ?? 1) > 0, sizes: p.sizes, colors: p.colors,
  };
}

function owner(ctx) {
  if (ctx.user) return { userId: ctx.user.id };
  if (ctx.guestId) return { guestId: ctx.guestId };
  return null;
}

function resolveProductId(args, ctx) {
  if (args.productId) return args.productId;
  if (args.index !== undefined) {
    const list = ctx.visibleProductIds?.length ? ctx.visibleProductIds : (ctx.lastProductIds || []);
    const idx = args.index < 0 ? list.length + args.index : args.index;
    return list[idx] ? String(list[idx]) : null;
  }
  return ctx.focusedProductId ? String(ctx.focusedProductId) : null;
}

const searchArgs = z.object({
  query: z.string().max(200).optional().describe('Free-text search, e.g. "wireless headphones"'),
  category: z.string().max(80).optional().describe('Category slug, e.g. "running-shoes", "mens-clothing"'),
  subcategory: z.string().max(80).optional(),
  brand: z.array(z.string().max(60)).max(5).optional().describe('Brand slugs'),
  color: z.array(z.string().max(30)).max(5).optional(),
  size: z.array(z.string().max(10)).max(5).optional(),
  material: z.array(z.string().max(30)).max(3).optional(),
  gender: z.enum(['men', 'women', 'kids', 'unisex']).optional(),
  minPrice: z.number().nonnegative().optional().describe('Minimum price in rupees'),
  maxPrice: z.number().positive().optional().describe('Maximum price in rupees'),
  minRating: z.number().min(0).max(5).optional(),
  minDiscount: z.number().min(0).max(90).optional(),
  inStock: z.boolean().optional(),
  sort: z.enum(SORTS).optional(),
  limit: z.number().int().min(1).max(12).optional(),
}).strict();

const tools = {
  searchProducts: {
    description: 'Search the live product catalog with structured filters. Use for any request to find, show or recommend products. Prices are in rupees.',
    schema: searchArgs,
    risk: 'read',
    async run(args, ctx) {
      const filters = filterState.clean({ ...args, q: args.query, query: undefined, limit: undefined });
      const r = await productSearchService.search({ ...filters, brand: args.brand, color: args.color, size: args.size, material: args.material }, { page: 1, limit: args.limit || 6, userId: ctx.user?.id, source: 'ai' });
      const vocab = await getVocabulary();
      const applied = filterState.clean({
        q: r.meta.textTerms?.length ? r.meta.textTerms.join(' ') : undefined,
        category: r.appliedFilters.category, subcategory: r.appliedFilters.subcategory, brand: r.appliedFilters.brands, color: r.appliedFilters.colors,
        size: r.appliedFilters.sizes, material: r.appliedFilters.materials, gender: r.appliedFilters.gender, minPrice: r.appliedFilters.minPrice,
        maxPrice: r.appliedFilters.maxPrice, minRating: r.appliedFilters.minRating, minDiscount: r.appliedFilters.minDiscount, inStock: r.appliedFilters.inStock,
        sort: args.sort || (r.appliedFilters.sort !== 'relevance' && r.appliedFilters.sort !== 'popularity' ? r.appliedFilters.sort : undefined),
      });
      return {
        success: true,
        resultCount: r.pagination.total,
        products: r.products.map(card),
        appliedFilters: applied,
        description: filterState.describe(applied, vocab),
        invalidFilters: r.meta.invalidFilters,
        relaxed: r.meta.relaxed,
        navigation: buildNavigation('product-listing', {}, applied),
      };
    },
  },

  navigateToPage: {
    description: `Navigate the customer to an internal page. Allowed targets: ${Object.keys(TARGETS).join(', ')}.`,
    schema: z.object({ target: z.enum(Object.keys(TARGETS)), slug: z.string().max(120).optional(), id: z.string().max(40).optional() }).strict(),
    risk: 'read',
    async run(args) {
      const nav = buildNavigation(args.target, { slug: args.slug, id: args.id });
      if (!nav) return { success: false, error: 'That page needs a valid product or order reference' };
      return { success: true, action: 'NAVIGATE', navigation: nav };
    },
  },

  applyFilters: {
    description: 'Apply (merge) filters on the product listing the customer is viewing, keeping unrelated filters.',
    schema: z.object({ filters: searchArgs.omit({ limit: true }) }).strict(),
    risk: 'read',
    async run(args, ctx) {
      const vocab = await getVocabulary();
      const patch = filterState.clean({ ...args.filters, q: args.filters.query, query: undefined });
      const merged = filterState.merge(ctx.filters || {}, patch, { vocab });
      return tools.updateFilters.finish(merged, ctx, 'APPLY_FILTERS');
    },
  },

  updateFilters: {
    description: 'Remove specific filters from the current product listing (e.g. remove color, remove price).',
    schema: z.object({ remove: z.array(z.enum(['q', 'category', 'subcategory', 'brand', 'color', 'size', 'material', 'gender', 'price', 'minPrice', 'maxPrice', 'minRating', 'minDiscount', 'inStock', 'sort', 'attrs'])).min(1) }).strict(),
    risk: 'read',
    async run(args, ctx) {
      return tools.updateFilters.finish(filterState.remove(ctx.filters || {}, args.remove), ctx, 'REMOVE_FILTERS');
    },
    async finish(filters, ctx, action) {
      const vocab = await getVocabulary();
      const { filters: valid, problems } = filterState.validateAgainstCatalog(filters, vocab);
      const r = await productSearchService.search(valid, { page: 1, limit: 1, log: false });
      return { success: true, action, filters: valid, problems, resultCount: r.pagination.total, description: filterState.describe(valid, vocab), navigation: buildNavigation('product-listing', {}, valid) };
    },
  },

  clearFilters: {
    description: 'Remove all filters from the product listing.',
    schema: z.object({}).strict(),
    risk: 'read',
    async run(_args, ctx) { return tools.updateFilters.finish(ctx.filters?.category ? { category: ctx.filters.category } : {}, ctx, 'CLEAR_FILTERS'); },
  },

  sortProducts: {
    description: 'Change the sort order of the current product listing without changing filters.',
    schema: z.object({ sort: z.enum(SORTS) }).strict(),
    risk: 'read',
    async run(args, ctx) { return tools.updateFilters.finish({ ...(ctx.filters || {}), sort: args.sort }, ctx, 'SORT_PRODUCTS'); },
  },

  getProductDetails: {
    description: 'Get full, factual details (specifications, variants, price, stock, return policy) of one product.',
    schema: z.object({ productId: objectId.optional(), slug: z.string().max(120).optional(), index: z.number().int().min(-1).max(49).optional() }).strict(),
    risk: 'read',
    async run(args, ctx) {
      const id = args.slug ? null : resolveProductId(args, ctx);
      const p = args.slug
        ? await Product.findOne({ slug: args.slug, status: 'active', deletedAt: null }).populate('brand', 'name seller').lean()
        : id && mongoose.isValidObjectId(id) ? await Product.findOne({ _id: id, status: 'active', deletedAt: null }).populate('brand', 'name seller').lean() : null;
      if (!p) return { success: false, error: 'I could not find that product. Which product do you mean?' };
      return {
        success: true,
        product: {
          ...card(p), sku: p.sku, description: p.shortDescription, material: p.material, gender: p.gender, warranty: p.warranty,
          returnPolicyDays: p.returnPolicyDays, seller: p.brand?.seller?.name,
          attributes: Object.fromEntries((p.attrs || []).map((a) => [a.k, a.v])),
          variants: p.variants.filter((v) => v.isActive !== false).map((v) => ({ sku: v.sku, size: v.size, color: v.color, price: v.price, inStock: v.stock > 0, stock: v.stock })),
        },
        navigation: buildNavigation('product', { slug: p.slug }),
      };
    },
  },

  compareProducts: {
    description: 'Compare 2-4 real products side by side using their stored attributes. Never invent specifications.',
    schema: z.object({ productIds: z.array(objectId).min(2).max(4) }).strict(),
    risk: 'read',
    async run(args) {
      const products = await Product.find({ _id: { $in: args.productIds }, status: 'active', deletedAt: null }).lean();
      if (products.length < 2) return { success: false, error: 'I need at least two available products to compare.' };
      const ordered = args.productIds.map((id) => products.find((p) => String(p._id) === id)).filter(Boolean);
      const attrKeys = [...new Set(ordered.flatMap((p) => (p.attrs || []).map((a) => a.k)))];
      const rows = [
        { label: 'Price', values: ordered.map((p) => p.price), type: 'money' },
        { label: 'MRP', values: ordered.map((p) => p.compareAtPrice), type: 'money' },
        { label: 'Discount', values: ordered.map((p) => `${p.discountPercent}%`) },
        { label: 'Rating', values: ordered.map((p) => (p.rating?.count ? `${p.rating.average} (${p.rating.count})` : 'No ratings yet')) },
        { label: 'Brand', values: ordered.map((p) => p.brandName) },
        { label: 'Sizes', values: ordered.map((p) => (p.sizes?.length ? p.sizes.join(', ') : '—')) },
        { label: 'Colours', values: ordered.map((p) => (p.colors?.length ? p.colors.join(', ') : '—')) },
        { label: 'Availability', values: ordered.map((p) => (p.totalStock > 0 ? 'In stock' : 'Out of stock')) },
        ...attrKeys.map((k) => ({ label: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), values: ordered.map((p) => (p.attrs || []).find((a) => a.k === k)?.v || '—') })),
      ];
      const cheapest = ordered.reduce((a, b) => (b.price < a.price ? b : a));
      const rated = ordered.filter((p) => p.rating?.count);
      const bestRated = rated.length ? rated.reduce((a, b) => (b.rating.average > a.rating.average ? b : a)) : null;
      return {
        success: true,
        comparison: { products: ordered.map(card), rows, facts: { cheapest: { id: String(cheapest._id), name: cheapest.name, price: cheapest.price }, bestRated: bestRated ? { id: String(bestRated._id), name: bestRated.name, rating: bestRated.rating.average } : null } },
      };
    },
  },

  addToCart: {
    description: 'Add a product to the customer cart. Provide size/colour or a variant SKU when the product has several variants.',
    schema: z.object({ productId: objectId.optional(), index: z.number().int().min(-1).max(49).optional(), variantSku: z.string().max(60).optional(), size: z.string().max(10).optional(), color: z.string().max(30).optional(), quantity: z.number().int().min(1).max(10).default(1) }).strict(),
    risk: 'low',
    async run(args, ctx) {
      const own = owner(ctx);
      if (!own) return { success: false, requiresAuth: true, error: 'Please sign in to use the cart.' };
      const id = resolveProductId(args, ctx);
      if (!id) return { success: false, needsClarification: true, error: 'Which product would you like me to add? Open a product or tell me which one.' };
      const p = await Product.findOne({ _id: id, status: 'active', deletedAt: null }).select('name slug variants').lean();
      if (!p) return { success: false, error: 'That product is not available.' };
      const active = p.variants.filter((v) => v.isActive !== false);
      let variant = args.variantSku ? active.find((v) => v.sku === args.variantSku.toUpperCase()) : null;
      if (!variant) {
        const matches = active.filter((v) => (!args.size || String(v.size).toUpperCase() === args.size.toUpperCase()) && (!args.color || String(v.color).toLowerCase() === args.color.toLowerCase()));
        const inStock = matches.filter((v) => v.stock > 0);
        if (inStock.length === 1 || (active.length === 1 && inStock.length)) [variant] = inStock;
        else if (!inStock.length) return { success: false, error: matches.length ? `${p.name} is out of stock in that option.` : 'That size/colour is not available for this product.', options: active.filter((v) => v.stock > 0).map((v) => ({ sku: v.sku, size: v.size, color: v.color })) };
        else {
          const sizes = [...new Set(inStock.map((v) => v.size).filter(Boolean))];
          const colors = [...new Set(inStock.map((v) => v.color).filter(Boolean))];
          return { success: false, needsVariant: true, productId: id, productName: p.name, error: `Which ${sizes.length > 1 ? 'size' : 'colour'} would you like for ${p.name}?${sizes.length > 1 ? ` Sizes: ${sizes.join(', ')}.` : ''}${colors.length > 1 ? ` Colours: ${colors.join(', ')}.` : ''}`, options: inStock.map((v) => ({ sku: v.sku, size: v.size, color: v.color })) };
        }
      }
      try {
        const cart = await cartService.addItem(own, { productId: id, variantSku: variant.sku, quantity: args.quantity || 1 });
        return { success: true, action: 'ADD_TO_CART', message: `Added ${args.quantity || 1} × ${p.name}${variant.size ? ` (size ${variant.size}` : ''}${variant.color ? `${variant.size ? ', ' : ' ('}${variant.color}` : ''}${variant.size || variant.color ? ')' : ''} to your cart.`, cart: { itemCount: cart.totals.itemCount, total: cart.totals.total }, product: { id, name: p.name, slug: p.slug, variantSku: variant.sku } };
      } catch (e) {
        if (e instanceof ApiError) return { success: false, error: e.message };
        throw e;
      }
    },
  },

  removeFromCart: {
    description: 'Remove a product from the cart. This is a sensitive action and needs explicit customer confirmation (confirmed=true).',
    schema: z.object({ productId: objectId.optional(), index: z.number().int().min(-1).max(49).optional(), confirmed: z.boolean().default(false) }).strict(),
    risk: 'sensitive',
    async run(args, ctx) {
      const own = owner(ctx);
      if (!own) return { success: false, requiresAuth: true, error: 'Please sign in to use the cart.' };
      const cart = await cartService.getOrCreate(own);
      const id = resolveProductId(args, ctx);
      const lines = cart.items.filter((i) => !id || String(i.product) === String(id));
      if (!lines.length) return { success: false, error: 'That product is not in your cart.' };
      if (lines.length > 1 || (!id && cart.items.length > 1)) return { success: false, needsClarification: true, error: 'Which item should I remove from your cart?' };
      const p = await Product.findById(lines[0].product).select('name').lean();
      if (!args.confirmed) return { success: false, requiresConfirmation: true, confirmationPrompt: `Remove ${p?.name || 'this item'} from your cart?`, pending: { tool: 'removeFromCart', args: { productId: String(lines[0].product) } } };
      const view = await cartService.removeItem(own, lines[0]._id);
      return { success: true, action: 'REMOVE_FROM_CART', message: `Removed ${p?.name || 'the item'} from your cart.`, cart: { itemCount: view.totals.itemCount, total: view.totals.total } };
    },
  },

  updateCartQuantity: {
    description: 'Change the quantity of a product already in the cart.',
    schema: z.object({ productId: objectId.optional(), index: z.number().int().min(-1).max(49).optional(), quantity: z.number().int().min(1).max(10) }).strict(),
    risk: 'low',
    async run(args, ctx) {
      const own = owner(ctx);
      if (!own) return { success: false, requiresAuth: true, error: 'Please sign in to use the cart.' };
      const cart = await cartService.getOrCreate(own);
      const id = resolveProductId(args, ctx);
      const lines = cart.items.filter((i) => (id ? String(i.product) === String(id) : true));
      if (lines.length !== 1) return { success: false, needsClarification: true, error: lines.length ? 'Which cart item do you mean?' : 'That product is not in your cart.' };
      try {
        const view = await cartService.updateItem(own, lines[0]._id, { quantity: args.quantity });
        return { success: true, action: 'UPDATE_CART_QUANTITY', message: `Quantity updated to ${args.quantity}.`, cart: { itemCount: view.totals.itemCount, total: view.totals.total } };
      } catch (e) { if (e instanceof ApiError) return { success: false, error: e.message }; throw e; }
    },
  },

  addToWishlist: {
    description: 'Save a product to the signed-in customer wishlist.',
    schema: z.object({ productId: objectId.optional(), index: z.number().int().min(-1).max(49).optional() }).strict(),
    risk: 'low',
    requiresAuth: true,
    async run(args, ctx) {
      const id = resolveProductId(args, ctx);
      if (!id) return { success: false, needsClarification: true, error: 'Which product should I save to your wishlist?' };
      const wl = await wishlistService.add(ctx.user.id, id);
      const p = await Product.findById(id).select('name').lean();
      return { success: true, action: 'ADD_TO_WISHLIST', message: `Saved ${p?.name || 'the product'} to your wishlist.`, wishlistCount: wl.items.length };
    },
  },

  getCart: {
    description: "Get the customer's current cart with server-calculated totals.",
    schema: z.object({}).strict(),
    risk: 'read',
    async run(_args, ctx) {
      const own = owner(ctx);
      if (!own) return { success: false, requiresAuth: true, error: 'Please sign in to view your cart.' };
      const v = await cartService.getView(own);
      return { success: true, cart: { items: v.items.map((i) => ({ name: i.name, quantity: i.quantity, size: i.size, color: i.color, unitPrice: i.unitPrice, issue: i.issue })), totals: v.totals, coupon: v.coupon }, navigation: buildNavigation('cart') };
    },
  },

  getCategories: {
    description: 'List the store categories and subcategories (names and slugs).',
    schema: z.object({}).strict(),
    risk: 'read',
    async run() {
      const tree = await categoryService.getTree();
      return { success: true, categories: tree.map((c) => ({ name: c.name, slug: c.slug, children: c.children.map((x) => ({ name: x.name, slug: x.slug })) })) };
    },
  },

  getOrderStatus: {
    description: "Get the status of the signed-in customer's order (latest order if no order number is given). Only the customer's own orders are accessible.",
    schema: z.object({ orderNumber: z.string().regex(/^[A-Za-z0-9]{6,24}$/).optional() }).strict(),
    risk: 'read',
    requiresAuth: true,
    async run(args, ctx) {
      // Ownership is enforced in the query itself: user = the authenticated customer.
      const q = { user: ctx.user.id };
      if (args.orderNumber) q.orderNumber = args.orderNumber.toUpperCase();
      const orders = await Order.find(q).sort({ createdAt: -1 }).limit(args.orderNumber ? 1 : 3).select('orderNumber status paymentStatus pricing.total createdAt tracking items.name items.quantity').lean();
      if (!orders.length) return { success: false, error: args.orderNumber ? `I couldn't find order ${args.orderNumber} on your account.` : "You don't have any orders yet." };
      return {
        success: true,
        orders: orders.map((o) => ({ id: String(o._id), orderNumber: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, total: o.pricing.total, placedAt: o.createdAt, estimatedDelivery: o.tracking?.estimatedDelivery, carrier: o.tracking?.carrier, trackingNumber: o.tracking?.trackingNumber, items: o.items.map((i) => `${i.quantity} × ${i.name}`).slice(0, 3) })),
        navigation: buildNavigation('order-detail', { id: String(orders[0]._id) }),
      };
    },
  },

  searchKnowledgeBase: {
    description: 'Search store policies, FAQs, size guides, warranty and support documents. Use for questions about shipping, returns, refunds, payments, sizing, materials and care.',
    schema: z.object({ query: z.string().min(2).max(300) }).strict(),
    risk: 'read',
    async run(args, ctx) {
      const r = await retrievalService.retrieve(args.query, { user: ctx.user, topK: ctx.ragConfig?.topK, minScore: ctx.ragConfig?.minScore, collections: ctx.ragConfig?.collections });
      return { success: true, found: r.chunks.length > 0, retrievalMs: r.retrievalMs, passages: r.chunks.map((c) => ({ documentId: c.documentId, title: c.title, text: c.text, score: c.score })) };
    },
  },

  getRecommendations: {
    description: 'Recommendations: similar products for a product, or popular/personalised picks.',
    schema: z.object({ productId: objectId.optional(), index: z.number().int().min(-1).max(49).optional() }).strict(),
    risk: 'read',
    async run(args, ctx) {
      const id = args.productId || (args.index !== undefined || ctx.focusedProductId ? resolveProductId(args, ctx) : null);
      if (id) {
        const products = await recommendationService.related(id, 6);
        return { success: true, basis: 'similar_products', products: products.map(card) };
      }
      const r = await recommendationService.forUser(ctx.user?.id, 6);
      return { success: true, basis: r.basis, personalized: r.personalized, products: r.products.map(card) };
    },
  },

  contactHumanSupport: {
    description: 'Hand the conversation over to a human support agent.',
    schema: z.object({ summary: z.string().min(3).max(500) }).strict(),
    risk: 'low',
    requiresAuth: true,
    async run(args, ctx) {
      const conv = await supportService.startConversation({ id: ctx.user.id, name: ctx.user.name, permissions: [] }, { subject: 'Assistant handoff', message: args.summary, source: 'ai_handoff', aiConversationId: ctx.conversationId });
      return { success: true, action: 'HUMAN_SUPPORT', conversationId: String(conv._id), message: 'I have connected you with our support team. An agent will reply here shortly.', navigation: buildNavigation('support') };
    },
  },
};

/** Validates and executes a tool call with authentication and error isolation. */
async function executeTool(name, rawArgs, ctx) {
  const tool = tools[name];
  if (!tool) return { success: false, error: `Unknown tool ${name}` };
  const parsed = tool.schema.safeParse(rawArgs || {});
  if (!parsed.success) return { success: false, error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}` };
  if (tool.requiresAuth && !ctx.user) return { success: false, requiresAuth: true, error: 'Please sign in so I can help with that.' };
  try {
    return await tool.run(parsed.data, ctx);
  } catch (err) {
    if (err instanceof ApiError) return { success: false, error: err.message };
    throw err;
  }
}

/** JSON-schema tool definitions for LLM function calling. */
function definitions() {
  return Object.entries(tools).map(([name, t]) => {
    const parameters = z.toJSONSchema(t.schema, { target: 'draft-7' });
    delete parameters.$schema;
    return { name, description: t.description, parameters };
  });
}

module.exports = { tools, executeTool, definitions, card, resolveProductId };
