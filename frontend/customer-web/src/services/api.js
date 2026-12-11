import { api, unwrap, unwrapFull } from './apiClient';

const orderTokenHeaders = (guestToken) => (guestToken ? { 'X-Order-Token': guestToken } : {});

/** Thin, typed-by-convention wrappers over the real REST API (/api/v1). */
export const authApi = {
  login: (body) => api.post('/auth/login', { ...body, client: 'web' }).then(unwrap),
  register: (body) => api.post('/auth/register', body).then(unwrap),
  logout: () => api.post('/auth/logout', {}, { _skipAuthRefresh: true }).then(unwrap),
  me: () => api.get('/auth/me').then(unwrap),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }).then(unwrapFull),
  resetPassword: (token, password) => api.post('/auth/reset-password', { token, password }).then(unwrapFull),
  verifyEmail: (token) => api.post('/auth/verify-email', { token }).then(unwrapFull),
  resendVerification: () => api.post('/auth/resend-verification').then(unwrapFull),
  changePassword: (body) => api.post('/auth/change-password', body).then(unwrapFull),
};

export const catalogApi = {
  list: (params) => api.get('/products', { params: { ...params, facets: true } }).then(unwrapFull),
  suggest: (q) => api.get('/products/suggest', { params: q ? { q } : {} }).then(unwrap),
  bySlug: (slug) => api.get(`/products/${encodeURIComponent(slug)}`).then(unwrap),
  byIds: (ids) => api.get('/products/by-ids', { params: { ids: ids.join(',') } }).then(unwrap),
  rail: (source, limit = 12) => api.get(`/products/${source}`, { params: { limit } }).then(unwrap),
  recommendations: (limit = 12) => api.get('/products/recommendations', { params: { limit } }).then(unwrapFull),
  related: (id, limit = 12) => api.get(`/products/${id}/related`, { params: { limit } }).then(unwrap),
  boughtTogether: (id) => api.get(`/products/${id}/bought-together`).then(unwrapFull),
  reviews: (id, params) => api.get(`/products/${id}/reviews`, { params }).then(unwrapFull),
  shippingEstimate: (postalCode) => api.get('/shipping/estimate', { params: { postalCode } }).then(unwrap),
  categories: () => api.get('/categories').then(unwrap),
  category: (slug) => api.get(`/categories/${slug}`).then(unwrap),
  brands: (params) => api.get('/brands', { params }).then(unwrapFull),
};

export const contentApi = {
  home: () => api.get('/content/home').then(unwrap),
  settings: () => api.get('/content/settings').then(unwrap),
  page: (slug) => api.get(`/content/pages/${slug}`).then(unwrap),
  coupons: () => api.get('/coupons').then(unwrap),
  subscribe: (email) => api.post('/newsletter/subscribe', { email, source: 'web_footer' }).then(unwrapFull),
};

export const cartApi = {
  get: (shippingMethod) => api.get('/cart', { params: shippingMethod ? { shippingMethod } : {} }).then(unwrap),
  add: (body) => api.post('/cart/items', body).then(unwrapFull),
  update: (itemId, body) => api.patch(`/cart/items/${itemId}`, body).then(unwrap),
  remove: (itemId) => api.delete(`/cart/items/${itemId}`).then(unwrap),
  clear: () => api.delete('/cart').then(unwrap),
  applyCoupon: (code) => api.post('/cart/apply-coupon', { code }).then(unwrap),
  removeCoupon: () => api.delete('/cart/remove-coupon').then(unwrap),
};

export const wishlistApi = {
  get: () => api.get('/wishlist').then(unwrap),
  add: (productId) => api.post(`/wishlist/${productId}`).then(unwrap),
  remove: (productId) => api.delete(`/wishlist/${productId}`).then(unwrap),
  moveToCart: (productId, variantSku) => api.post(`/wishlist/${productId}/move-to-cart`, variantSku ? { variantSku } : {}).then(unwrap),
};

export const checkoutApi = {
  validate: (body) => api.post('/checkout/validate', body).then(unwrap),
  createOrder: (body, idempotencyKey) => api.post('/orders', body, { headers: { 'Idempotency-Key': idempotencyKey } }).then(unwrapFull),
};

export const orderApi = {
  list: (params) => api.get('/orders', { params }).then(unwrapFull),
  get: (id, guestToken) => api.get(`/orders/${id}`, { headers: orderTokenHeaders(guestToken) }).then(unwrap),
  tracking: (id, guestToken) => api.get(`/orders/${id}/tracking`, { headers: orderTokenHeaders(guestToken) }).then(unwrap),
  cancel: (id, reason, guestToken) => api.post(`/orders/${id}/cancel`, reason ? { reason } : {}, { headers: orderTokenHeaders(guestToken) }).then(unwrapFull),
  requestReturn: (id, body) => api.post(`/orders/${id}/return`, body).then(unwrapFull),
  returns: () => api.get('/orders/returns').then(unwrap),
  refunds: () => api.get('/orders/refunds').then(unwrap),
  invoiceHtml: (id) => api.get(`/orders/${id}/invoice`, { responseType: 'text', transformResponse: (d) => d }).then((r) => r.data),
};

export const paymentApi = {
  createOrder: (orderId, guestToken) => api.post('/payments/create-order', { orderId, ...(guestToken ? { guestToken } : {}) }).then(unwrap),
  verify: (body, guestToken) => api.post('/payments/verify', { ...body, ...(guestToken ? { guestToken } : {}) }).then(unwrap),
  failure: (body, guestToken) => api.post('/payments/failure', { ...body, ...(guestToken ? { guestToken } : {}) }).then(unwrap),
  testAuthorize: (body, guestToken) => api.post('/payments/test-gateway/authorize', { ...body, ...(guestToken ? { guestToken } : {}) }).then(unwrap),
};

export const reviewApi = {
  create: (body) => api.post('/reviews', body).then(unwrapFull),
  helpful: (id) => api.post(`/reviews/${id}/helpful`).then(unwrapFull),
  report: (id, reason) => api.post(`/reviews/${id}/report`, { reason }).then(unwrapFull),
  mine: () => api.get('/reviews/mine').then(unwrap),
  uploadImages: (files) => {
    const form = new FormData();
    files.forEach((f) => form.append('images', f));
    return api.post('/uploads/review-images', form).then(unwrap);
  },
};

export const accountApi = {
  updateProfile: (body) => api.patch('/users/me', body).then(unwrap),
  updatePreferences: (body) => api.put('/users/me/preferences', body).then(unwrap),
  addresses: () => api.get('/users/me/addresses').then(unwrap),
  createAddress: (body) => api.post('/users/me/addresses', body).then(unwrap),
  updateAddress: (id, body) => api.patch(`/users/me/addresses/${id}`, body).then(unwrap),
  deleteAddress: (id) => api.delete(`/users/me/addresses/${id}`).then(unwrap),
  recentlyViewed: () => api.get('/users/me/recently-viewed').then(unwrap),
  clearRecentlyViewed: () => api.delete('/users/me/recently-viewed').then(unwrap),
  notifications: (params) => api.get('/notifications', { params }).then(unwrapFull),
  readNotification: (id) => api.post(`/notifications/${id}/read`).then(unwrap),
  readAllNotifications: () => api.post('/notifications/read-all').then(unwrap),
};

export const supportApi = {
  list: () => api.get('/support/conversations').then(unwrap),
  start: (body) => api.post('/support/conversations', { ...body, source: 'web' }).then(unwrap),
  messages: (id) => api.get(`/support/conversations/${id}/messages`).then(unwrap),
  send: (id, body) => api.post(`/support/conversations/${id}/messages`, { body }).then(unwrap),
  markRead: (id) => api.post(`/support/conversations/${id}/read`).then(unwrap),
};

export const aiApi = {
  chat: (body) => api.post('/ai/chat', { channel: 'web', ...body }, { timeout: 60000 }).then(unwrap),
  conversations: () => api.get('/ai/conversations').then(unwrap),
  conversation: (id) => api.get(`/ai/conversations/${id}`).then(unwrap),
  deleteConversation: (id) => api.delete(`/ai/conversations/${id}`).then(unwrap),
  feedback: (body) => api.post('/ai/feedback', body).then(unwrapFull),
  health: () => api.get('/ai/health').then(unwrap),
};

export const voiceApi = {
  capabilities: () => api.get('/voice/capabilities').then(unwrap),
  transcribe: (blob) => {
    const form = new FormData();
    form.append('audio', blob, `voice.${(blob.type.split('/')[1] || 'webm').split(';')[0]}`);
    return api.post('/voice/transcribe', form, { timeout: 45000 }).then(unwrap);
  },
  interpret: (body) => api.post('/voice/interpret', { platform: 'web', ...body }).then(unwrap),
  execute: (body) => api.post('/voice/execute', body).then(unwrapFull),
};
