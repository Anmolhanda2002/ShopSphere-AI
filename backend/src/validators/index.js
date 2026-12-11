'use strict';
const { z } = require('zod');
const { ORDER_STATUS, ROLE_DEFINITIONS, STAFF_ROLES } = require('../constants');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = z.object({ id: objectId });
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(8, 'Password must be at least 8 characters').max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter').regex(/\d/, 'Password must contain a number');
const page = z.coerce.number().int().min(1).max(10000).optional();
const limit = z.coerce.number().int().min(1).max(100).optional();
const phone = z.string().trim().regex(/^\+?[0-9]{10,13}$/, 'Invalid phone number');
const boolStr = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

const auth = {
  register: z.object({ name: z.string().trim().min(2).max(100), email, password, phone: phone.optional(), client: z.enum(['web', 'mobile']).optional() }),
  login: z.object({ email, password: z.string().min(1).max(128), client: z.enum(['web', 'mobile']).optional() }),
  refresh: z.object({ refreshToken: z.string().min(10).max(200).optional(), client: z.enum(['web', 'mobile']).optional() }),
  forgot: z.object({ email }),
  reset: z.object({ token: z.string().min(10).max(200), password }),
  verify: z.object({ token: z.string().min(10).max(200) }),
  changePassword: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }),
};

const address = z.object({
  label: z.string().trim().max(30).optional(),
  fullName: z.string().trim().min(2).max(100),
  phone,
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(100).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Invalid PIN code'),
  country: z.literal('IN').optional(),
  isDefault: z.boolean().optional(),
});

const user = {
  profile: z.object({ name: z.string().trim().min(2).max(100).optional(), phone: phone.optional().or(z.literal('')), avatar: z.string().url().max(500).optional() }),
  preferences: z.object({
    notifications: z.object({ inApp: z.boolean().optional(), email: z.boolean().optional(), sms: z.boolean().optional(), push: z.boolean().optional() }).optional(),
    marketing: z.boolean().optional(),
    personalization: z.boolean().optional(),
  }),
  pushToken: z.object({ token: z.string().min(10).max(300), platform: z.enum(['expo', 'web']) }),
  address,
  addressUpdate: address.partial(),
};

const productListQuery = z.object({
  page, limit,
  facets: boolStr.optional(),
}).passthrough(); // filter params are normalised & validated by productSearchService

const cart = {
  add: z.object({ productId: objectId, variantSku: z.string().trim().max(60).optional(), quantity: z.coerce.number().int().min(1).max(10).default(1) }),
  update: z.object({ quantity: z.coerce.number().int().min(1).max(10).optional(), variantSku: z.string().trim().max(60).optional() }).refine((d) => d.quantity || d.variantSku, 'quantity or variantSku required'),
  coupon: z.object({ code: z.string().trim().min(3).max(30) }),
  itemParam: z.object({ itemId: objectId }),
};

const checkout = {
  validate: z.object({ shippingMethod: z.enum(['standard', 'express']).optional(), paymentMethod: z.enum(['online', 'cod']).optional(), postalCode: z.string().regex(/^\d{6}$/).optional() }),
  createOrder: z.object({
    addressId: objectId.optional(),
    address: address.omit({ label: true, isDefault: true }).optional(),
    shippingMethod: z.enum(['standard', 'express']).default('standard'),
    paymentMethod: z.enum(['online', 'cod']),
    guestEmail: email.optional(),
    notes: z.string().max(300).optional(),
  }).refine((d) => d.addressId || d.address, 'Shipping address is required'),
  cancel: z.object({ reason: z.string().trim().max(300).optional() }),
  returnReq: z.object({
    reason: z.enum(['damaged', 'wrong_item', 'size_issue', 'quality', 'not_as_described', 'changed_mind', 'other']),
    comment: z.string().trim().max(1000).optional(),
    items: z.array(z.object({ variantSku: z.string().max(60), quantity: z.number().int().min(1).max(10) })).max(50).optional(),
    images: z.array(z.string().url().max(500)).max(5).optional(),
  }),
};

const payment = {
  createOrder: z.object({ orderId: z.string().min(6).max(40), guestToken: z.string().max(100).optional() }),
  verify: z.object({ providerOrderId: z.string().min(5).max(100), providerPaymentId: z.string().min(5).max(100), signature: z.string().min(10).max(200), guestToken: z.string().max(100).optional() }),
  failure: z.object({ providerOrderId: z.string().min(5).max(100), reason: z.string().max(300).optional(), guestToken: z.string().max(100).optional() }),
  testAuthorize: z.object({ providerOrderId: z.string().min(5).max(100), outcome: z.enum(['success', 'failure']), guestToken: z.string().max(100).optional() }),
};

const review = {
  create: z.object({ productId: objectId, rating: z.number().int().min(1).max(5), title: z.string().trim().max(120).optional(), body: z.string().trim().min(5).max(3000), images: z.array(z.string().url().max(500)).max(5).optional() }),
  update: z.object({ rating: z.number().int().min(1).max(5).optional(), title: z.string().trim().max(120).optional(), body: z.string().trim().min(5).max(3000).optional(), images: z.array(z.string().url().max(500)).max(5).optional() }),
  report: z.object({ reason: z.string().trim().min(3).max(300) }),
  list: z.object({ page, limit, sort: z.enum(['recent', 'helpful', 'highest', 'lowest']).optional(), rating: z.coerce.number().int().min(1).max(5).optional(), withImages: boolStr.optional() }),
  moderate: z.object({ status: z.enum(['approved', 'rejected']), note: z.string().max(300).optional() }),
};

const uiContext = z.object({
  route: z.string().max(300).optional(),
  filters: z.record(z.string(), z.any()).optional(),
  focusedProductId: objectId.optional(),
  visibleProductIds: z.array(objectId).max(50).optional(),
  compareIds: z.array(objectId).max(4).optional(),
  guestId: z.string().max(64).optional(),
}).strip();

const ai = {
  chat: z.object({ message: z.string().trim().min(1).max(2000), conversationId: objectId.optional(), channel: z.enum(['web', 'mobile', 'voice']).optional(), context: uiContext.optional() }),
  feedback: z.object({ messageId: objectId, rating: z.enum(['up', 'down']), comment: z.string().max(500).optional() }),
};

const voice = {
  interpret: z.object({ transcript: z.string().trim().min(1).max(300), context: uiContext.optional(), platform: z.enum(['web', 'mobile']).optional(), sessionId: z.string().max(64).optional() }),
  execute: z.object({
    action: z.enum(['ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'ADD_TO_WISHLIST', 'CHECKOUT']),
    payload: z.object({ productId: objectId.optional(), quantity: z.number().int().min(1).max(10).optional(), variant: z.object({ size: z.string().max(10).optional(), color: z.string().max(40).optional(), sku: z.string().max(60).optional() }).optional() }).optional(),
    confirmed: z.boolean().optional(),
  }),
};

const support = {
  start: z.object({ subject: z.string().trim().min(3).max(120), message: z.string().trim().min(1).max(5000), orderId: objectId.optional(), source: z.enum(['web', 'mobile']).optional() }),
  message: z.object({ body: z.string().trim().max(5000).default(''), attachments: z.array(z.object({ url: z.string().url().max(500), name: z.string().max(200), mimeType: z.string().max(80), size: z.number().max(10 * 1024 * 1024) })).max(3).optional(), clientMessageId: z.string().max(64).optional(), isInternal: z.boolean().optional() }),
  update: z.object({ assignedTo: objectId.nullable().optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), status: z.enum(['open', 'pending', 'closed']).optional() }),
};

const variantInput = z.object({
  _id: objectId.optional(),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,60}$/),
  size: z.string().trim().max(10).optional(),
  color: z.string().trim().max(40).optional(),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  price: z.number().int().positive(),
  compareAtPrice: z.number().int().positive().optional(),
  stock: z.number().int().min(0).max(100000),
  image: z.string().url().max(500).optional(),
  isActive: z.boolean().optional(),
}).refine((v) => !v.compareAtPrice || v.compareAtPrice >= v.price, 'compareAtPrice must be >= price');

const productBase = z.object({
  name: z.string().trim().min(3).max(200),
  slug: z.string().trim().max(200).optional(),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/),
  shortDescription: z.string().max(500).optional(),
  description: z.string().max(10000).optional(),
  category: objectId,
  brand: objectId,
  gender: z.enum(['men', 'women', 'kids', 'unisex']).nullable().optional(),
  images: z.array(z.object({ url: z.string().url().max(500), alt: z.string().max(200).optional() })).max(15).optional(),
  videos: z.array(z.object({ url: z.string().url().max(500), title: z.string().max(200).optional() })).max(5).optional(),
  attributes: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,30}$/), z.string().max(100)).optional(),
  variants: z.array(variantInput).min(1).max(100),
  tags: z.array(z.string().trim().max(40)).max(30).optional(),
  searchKeywords: z.array(z.string().trim().max(60)).max(30).optional(),
  seo: z.object({ title: z.string().max(120).optional(), description: z.string().max(300).optional() }).optional(),
  status: z.enum(['draft', 'active', 'inactive', 'scheduled']).optional(),
  publishAt: z.coerce.date().optional().nullable(),
  isFeatured: z.boolean().optional(),
  isBestseller: z.boolean().optional(),
  isNewArrival: z.boolean().optional(),
  warranty: z.string().max(200).optional(),
  returnPolicyDays: z.number().int().min(0).max(90).optional(),
  sizeGuide: z.string().max(2000).optional(),
});

const admin = {
  product: productBase,
  productUpdate: productBase.partial(),
  category: z.object({
    name: z.string().trim().min(2).max(80), slug: z.string().max(80).optional(), description: z.string().max(1000).optional(), image: z.string().url().max(500).optional(),
    parent: objectId.nullable().optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional(), isFeatured: z.boolean().optional(),
    taxRateBp: z.number().int().min(0).max(2800).optional(), gender: z.enum(['men', 'women', 'kids']).nullable().optional(),
    filters: z.array(z.object({ key: z.string().regex(/^(brand|price|rating|discount|availability|size|color|gender|material|attr\.[a-zA-Z][a-zA-Z0-9]{0,30})$/), label: z.string().max(40), type: z.enum(['multi', 'range', 'boolean']) })).max(20).optional(),
    synonyms: z.array(z.string().max(40)).max(20).optional(),
    seo: z.object({ title: z.string().max(120).optional(), description: z.string().max(300).optional() }).optional(),
  }),
  reorder: z.object({ items: z.array(z.object({ id: objectId, sortOrder: z.number().int() })).min(1).max(500) }),
  brand: z.object({ name: z.string().trim().min(1).max(80), slug: z.string().max(80).optional(), logo: z.string().url().max(500).optional(), description: z.string().max(2000).optional(), website: z.string().url().max(300).optional(), isActive: z.boolean().optional(), isFeatured: z.boolean().optional(), seller: z.object({ name: z.string().max(100).optional(), rating: z.number().min(0).max(5).optional(), location: z.string().max(100).optional() }).optional() }),
  orderStatus: z.object({ status: z.enum(Object.values(ORDER_STATUS)), reason: z.string().max(300).optional() }),
  tracking: z.object({ carrier: z.string().trim().min(2).max(40), trackingNumber: z.string().trim().min(4).max(60), estimatedDelivery: z.coerce.date().optional(), markShipped: z.boolean().optional() }),
  cancel: z.object({ reason: z.string().trim().min(3).max(300) }),
  refund: z.object({ amount: z.number().int().positive().optional(), reason: z.string().trim().min(3).max(300) }),
  returnDecision: z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(300).optional(), refund: z.boolean().optional() }),
  stockAdjust: z.object({ productId: objectId, variantSku: z.string().trim().toUpperCase().max(60), delta: z.number().int().refine((n) => n !== 0, 'delta cannot be 0'), type: z.enum(['restock', 'adjustment', 'purchase']).default('adjustment'), reason: z.string().trim().min(3).max(200), reference: z.string().max(80).optional(), unitCost: z.number().int().min(0).optional() }),
  inventoryMeta: z.object({ warehouse: z.string().max(40).optional(), binLocation: z.string().max(40).optional(), lowStockThreshold: z.number().int().min(0).max(10000).optional(), reorderQuantity: z.number().int().min(0).max(100000).optional(), supplier: z.object({ name: z.string().max(100).optional(), contact: z.string().max(50).optional(), email: z.string().email().optional(), leadTimeDays: z.number().int().min(0).max(365).optional() }).optional() }),
  customerStatus: z.object({ status: z.enum(['active', 'blocked']) }),
  note: z.object({ text: z.string().trim().min(1).max(1000) }),
  coupon: z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/), description: z.string().max(200).optional(), type: z.enum(['percentage', 'fixed']), value: z.number().positive(),
    maxDiscount: z.number().int().positive().optional().nullable(), minOrderAmount: z.number().int().min(0).optional(), applicableCategories: z.array(objectId).optional(),
    applicableProducts: z.array(objectId).optional(), applicableBrands: z.array(objectId).optional(), firstOrderOnly: z.boolean().optional(),
    startsAt: z.coerce.date().optional(), expiresAt: z.coerce.date().optional().nullable(), usageLimit: z.number().int().positive().optional().nullable(),
    perUserLimit: z.number().int().min(0).optional(), isActive: z.boolean().optional(), isPublic: z.boolean().optional(),
  }),
  promotion: z.object({ name: z.string().trim().min(3).max(100), description: z.string().max(300).optional(), discountPercent: z.number().int().min(1).max(90), categories: z.array(objectId).optional(), brands: z.array(objectId).optional(), products: z.array(objectId).optional(), startsAt: z.coerce.date(), endsAt: z.coerce.date(), bannerText: z.string().max(120).optional() }).refine((d) => d.endsAt > d.startsAt, 'endsAt must be after startsAt'),
  banner: z.object({ title: z.string().trim().min(2).max(120), subtitle: z.string().max(200).optional(), image: z.string().url().max(500), mobileImage: z.string().url().max(500).optional(), ctaLabel: z.string().max(40).optional(), ctaLink: z.string().regex(/^\/[A-Za-z0-9\-_/?=&%.,]*$/, 'Internal links only').max(300).optional(), placement: z.enum(['hero', 'promo', 'seasonal', 'offer']), theme: z.enum(['light', 'dark']).optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional(), startsAt: z.coerce.date().optional().nullable(), endsAt: z.coerce.date().optional().nullable() }),
  contentBlock: z.object({ title: z.string().max(200).optional(), body: z.string().max(50000).optional(), sectionType: z.enum(['hero', 'promo_banners', 'featured_categories', 'product_rail', 'seasonal', 'offers', 'brands', 'recently_viewed', 'testimonials', 'newsletter', 'recommended']).nullable().optional(), config: z.record(z.string(), z.any()).optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional(), seo: z.object({ title: z.string().max(120).optional(), description: z.string().max(300).optional() }).optional() }),
  contentKey: z.object({ kind: z.enum(['page', 'home_section', 'setting']), key: z.string().regex(/^[a-z0-9-_]{2,60}$/) }),
  role: z.object({ permissions: z.array(z.string().max(40)).max(50) }),
  staff: z.object({ name: z.string().trim().min(2).max(100), email, password, role: z.enum(STAFF_ROLES) }),
  staffUpdate: z.object({ role: z.enum(Object.keys(ROLE_DEFINITIONS)).optional(), status: z.enum(['active', 'blocked']).optional() }),
  aiConfig: z.object({
    enabled: z.boolean().optional(), voiceEnabled: z.boolean().optional(),
    provider: z.enum(['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama']).optional(), model: z.string().max(100).optional(), baseUrl: z.string().url().max(300).optional().or(z.literal('')),
    apiKey: z.string().max(400).optional(), clearApiKey: z.boolean().optional(),
    fallbackProvider: z.enum(['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama']).optional(), fallbackModel: z.string().max(100).optional(), fallbackBaseUrl: z.string().url().max(300).optional().or(z.literal('')), fallbackApiKey: z.string().max(400).optional(),
    temperature: z.number().min(0).max(2).optional(), maxOutputTokens: z.number().int().min(64).max(8192).optional(), systemPrompt: z.string().max(6000).optional(), personality: z.string().max(200).optional(),
    fallbackResponse: z.string().max(500).optional(),
    rag: z.object({ enabled: z.boolean().optional(), topK: z.number().int().min(1).max(20).optional(), minScore: z.number().min(0).max(1).optional(), collections: z.array(z.string().max(40)).max(20).optional() }).optional(),
    rateLimit: z.object({ windowSeconds: z.number().int().min(10).max(3600).optional(), maxRequests: z.number().int().min(1).max(1000).optional() }).optional(),
    costPer1kInputTokens: z.number().min(0).optional(), costPer1kOutputTokens: z.number().min(0).optional(),
  }),
  knowledgeArticle: z.object({ title: z.string().trim().min(3).max(200), content: z.string().min(20).max(200000), sourceType: z.enum(['article', 'policy', 'faq', 'size_guide', 'warranty', 'support_doc']).default('article'), category: z.string().max(40).optional(), visibility: z.enum(['public', 'internal']).default('public'), allowedRoles: z.array(z.enum(STAFF_ROLES)).optional() }),
  knowledgeUploadMeta: z.object({ title: z.string().max(200).optional(), category: z.string().max(40).optional(), visibility: z.enum(['public', 'internal']).optional() }),
  dateRange: z.object({ range: z.enum(['today', 'yesterday', '7d', '30d', '90d', 'custom']).optional(), from: z.string().max(40).optional(), to: z.string().max(40).optional() }),
  broadcast: z.object({ title: z.string().min(3).max(100), body: z.string().min(3).max(300), link: z.string().regex(/^\/[A-Za-z0-9\-_/?=&%.,]*$/).max(200).optional() }),
};

const misc = {
  newsletter: z.object({ email, source: z.string().max(30).optional() }),
  track: z.object({ event: z.string().max(40), sessionId: z.string().max(64).optional(), platform: z.enum(['web', 'mobile']).optional(), productId: objectId.optional(), properties: z.record(z.string(), z.any()).optional() }),
  shippingEstimate: z.object({ postalCode: z.string().regex(/^\d{6}$/), method: z.enum(['standard', 'express']).optional() }),
};

module.exports = { objectId, idParam, page, limit, auth, user, cart, checkout, payment, review, ai, voice, support, admin, misc, productListQuery, z };
