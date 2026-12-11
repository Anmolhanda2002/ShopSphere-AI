'use strict';
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('expect');
const crypto = require('crypto');
const { setup, teardown, api, registerCustomer, staffToken, auth, ADDRESS, stockedProduct } = require('./helpers');
const { executeTool } = require('../src/ai/tools');
const { actionSchema } = require('../src/ai/voice/intentSchema');
const { allIdle } = require('../src/queues/queueFactory');

beforeAll(setup);
afterAll(teardown);

const interpret = (transcript, context = {}, token) => {
  const req = api().post('/api/v1/voice/interpret').send({ transcript, context });
  return token ? req.set(auth(token)) : req.set('X-Guest-Id', 'voice-test-guest-0001');
};

describe('Voice intent → validated actions synced with backend results', () => {
  test('"Show me men\'s black shirts under 1000 rupees"', async () => {
    const r = (await interpret("Show me men's black shirts under 1000 rupees")).body.data;
    expect(r.action).toBe('APPLY_FILTERS');
    expect(r.data.filters).toMatchObject({ category: 'mens-clothing', subcategory: 'shirts', gender: 'men', color: ['Black'], maxPrice: 1000 });
    expect(r.navigation.route).toMatch(/^\/products\?/);
    const listed = await api().get(r.navigation.route.replace('/products', '/api/v1/products'));
    expect(listed.body.pagination.total).toBe(r.data.resultCount); // count comes from the backend
  });

  test('multi-turn refinement keeps unrelated filters', async () => {
    let filters = {};
    const turn = async (text) => {
      const r = (await interpret(text, { route: '/products', filters })).body.data;
      filters = r.data?.filters || filters;
      return r;
    };
    await turn('Show me clothes');
    expect(filters.category).toBe('fashion');
    await turn("Only men's clothes");
    expect(filters.gender).toBe('men');
    await turn('Black color');
    expect(filters).toMatchObject({ gender: 'men', color: ['Black'] });
    await turn('Under 1500');
    expect(filters).toMatchObject({ gender: 'men', color: ['Black'], maxPrice: 1500 });
    await turn('Sort by lowest price');
    expect(filters).toMatchObject({ color: ['Black'], maxPrice: 1500, sort: 'price_asc' });
    const removed = await turn('Remove the color filter');
    expect(removed.intent).toBe('REMOVE_FILTERS');
    expect(filters.color).toBeUndefined();
    expect(filters).toMatchObject({ gender: 'men', maxPrice: 1500, sort: 'price_asc' });
    await turn('Change the maximum price to 2000');
    expect(filters.maxPrice).toBe(2000);
    await turn('Show only black and blue products');
    expect(filters.color).toEqual(['Black', 'Blue']);
    await turn('Keep the brand filter but remove the price filter');
    expect(filters.maxPrice).toBeUndefined();
    const cleared = await turn('Remove all filters');
    expect(cleared.intent).toBe('CLEAR_FILTERS');
    expect(filters).toEqual({});
  });

  test('navigation, sorting, discount/rating filters and unsupported values', async () => {
    expect((await interpret('Go to my cart')).body.data.navigation.target).toBe('cart');
    expect((await interpret('Open home page')).body.data.navigation.route).toBe('/');
    const orders = (await interpret('Show my orders')).body.data;
    expect(orders.requiresAuth).toBe(true); // guest
    expect((await interpret('Show products with at least 20 percent discount')).body.data.data.filters.minDiscount).toBe(20);
    expect((await interpret('Show only products with a rating above 4')).body.data.data.filters.minRating).toBe(4);
    expect((await interpret('Show me mobile phones')).body.data.data.filters.category).toBe('smartphones');
    expect((await interpret('Show Nike shoes')).body.data.data.filters).toMatchObject({ brand: ['nike'], category: 'footwear' });
  });

  test('sensitive actions require confirmation; execute enforces it', async () => {
    const { product } = await stockedProduct();
    const r = (await interpret('Buy this', { focusedProductId: String(product._id) })).body.data;
    expect(r.requiresConfirmation).toBe(true);
    expect(r.confirmationPrompt).toMatch(/checkout/i);
    await api().post('/api/v1/voice/execute').set('X-Guest-Id', 'voice-test-guest-0001').send({ action: 'REMOVE_FROM_CART', payload: { productId: String(product._id) } }).expect(400);
    await api().post('/api/v1/voice/execute').set('X-Guest-Id', 'voice-test-guest-0001').send({ action: 'DELETE_DATABASE', payload: {} }).expect(400);
  });

  test('"Add two of these" adds the focused product via the real cart', async () => {
    const { product, variant } = await stockedProduct({ 'variants.1': { $exists: false } });
    const gid = `guest-${crypto.randomUUID()}`;
    const r = (await api().post('/api/v1/voice/interpret').set('X-Guest-Id', gid).send({ transcript: 'Add two of these to my cart', context: { focusedProductId: String(product._id) } })).body.data;
    expect(r.action).toBe('ADD_TO_CART');
    expect(r.payload.quantity).toBe(2);
    const ex = await api().post('/api/v1/voice/execute').set('X-Guest-Id', gid).send({ action: r.action, payload: r.payload });
    expect(ex.body.data.success).toBe(true);
    const cart = await api().get('/api/v1/cart').set('X-Guest-Id', gid);
    expect(cart.body.data.items.find((i) => i.variantSku === variant.sku).quantity).toBe(2);
  });

  test('ambiguous product reference asks for clarification', async () => {
    const r = (await interpret('Add this to my wishlist')).body.data;
    expect(r.needsClarification).toBe(true);
  });

  test('action schema rejects arbitrary routes/code', () => {
    expect(actionSchema.safeParse({ intent: 'NAVIGATE', navigation: { target: 'https://evil.example' } }).success).toBe(false);
    expect(actionSchema.safeParse({ intent: 'RUN_JS', entities: {} }).success).toBe(false);
    expect(actionSchema.safeParse({ intent: 'NAVIGATE', navigation: { target: 'cart' }, script: 'alert(1)' }).success).toBe(false);
  });
});

describe('AI assistant (rule-based engine without an LLM key) & tools', () => {
  test('search, then compare the first two using real product data, persisted in MongoDB', async () => {
    const gid = `guest-${crypto.randomUUID()}`;
    const r1 = await api().post('/api/v1/ai/chat').set('X-Guest-Id', gid).send({ message: "Show me a good men's running shoe under ₹2,000" });
    expect(r1.status).toBe(200);
    const m1 = r1.body.data.message;
    expect(m1.engine).toBe('rule-based');
    expect(m1.products.length).toBeGreaterThan(0);
    expect(m1.products.every((p) => p.price <= 200000)).toBe(true);
    const r2 = await api().post('/api/v1/ai/chat').set('X-Guest-Id', gid).send({ message: 'Compare the first two shoes', conversationId: r1.body.data.conversationId });
    const m2 = r2.body.data.message;
    expect(m2.comparison.products.map((p) => p.id)).toEqual(m1.products.slice(0, 2).map((p) => p.id));
    const conv = await api().get(`/api/v1/ai/conversations/${r1.body.data.conversationId}`).set('X-Guest-Id', gid);
    expect(conv.body.data.messages.length).toBe(4);
    // another guest cannot read it
    await api().get(`/api/v1/ai/conversations/${r1.body.data.conversationId}`).set('X-Guest-Id', `guest-${crypto.randomUUID()}`).expect(404);
  });

  test('order lookup tool enforces authentication and ownership', async () => {
    const guestRes = await executeTool('getOrderStatus', {}, { user: null });
    expect(guestRes.requiresAuth).toBe(true);
    const owner = await registerCustomer('aiorder');
    const { product, variant } = await stockedProduct();
    await api().post('/api/v1/cart/items').set(auth(owner.token)).send({ productId: String(product._id), variantSku: variant.sku }).expect(200);
    const order = (await api().post('/api/v1/orders').set(auth(owner.token)).send({ address: ADDRESS, paymentMethod: 'cod' })).body.data.order;
    const intruder = await registerCustomer('aiintruder');
    const me = await api().get('/api/v1/auth/me').set(auth(intruder.token));
    const stolen = await executeTool('getOrderStatus', { orderNumber: order.orderNumber }, { user: { id: me.body.data._id, name: 'x' } });
    expect(stolen.success).toBe(false);
    const chat = await api().post('/api/v1/ai/chat').set(auth(owner.token)).send({ message: 'What is the status of my order?' });
    expect(chat.body.data.message.content).toContain(order.orderNumber);
  });

  test('RAG answers policy questions from retrieved knowledge with sources', async () => {
    const r = await api().post('/api/v1/ai/chat').set('X-Guest-Id', `guest-${crypto.randomUUID()}`).send({ message: 'What is the difference between cotton and polyester?' });
    const m = r.body.data.message;
    expect(m.sources.length).toBeGreaterThan(0);
    expect(m.content.toLowerCase()).toContain('polyester');
    const ret = await api().post('/api/v1/ai/chat').set('X-Guest-Id', `guest-${crypto.randomUUID()}`).send({ message: 'How many days do I have to return a product?' });
    expect(ret.body.data.message.content).toMatch(/7 days/);
  });

  test('admin knowledge upload → background indexing → retrieval; internal docs hidden from customers', async () => {
    const admin = await staffToken();
    const doc = await api().post('/api/v1/admin/knowledge/documents').set(auth(admin))
      .attach('file', Buffer.from('# Gift wrapping\n\nGift wrapping costs ₹49 per item and includes a handwritten note. Select it at checkout.'), { filename: 'gift.md', contentType: 'text/markdown' })
      .field('title', 'Gift wrapping').field('visibility', 'public');
    expect(doc.status).toBe(201);
    await api().post('/api/v1/admin/knowledge/documents').set(auth(admin)).send({ title: 'Internal escalation matrix', content: 'Escalate refunds above fifty thousand rupees to the finance lead Ravi within two hours of the request.', visibility: 'internal' }).expect(201);
    await allIdle();
    const docs = await api().get('/api/v1/admin/knowledge/documents').set(auth(admin));
    expect(docs.body.data.find((d) => d.title === 'Gift wrapping').status).toBe('indexed');
    const customer = await executeTool('searchKnowledgeBase', { query: 'escalate refunds finance lead' }, { user: null });
    expect(customer.passages.some((p) => /Ravi/.test(p.text))).toBe(false);
    const staff = await api().get('/api/v1/admin/knowledge/search?q=escalate refunds finance lead').set(auth(admin));
    expect(staff.body.data.chunks.some((c) => /Ravi/.test(c.text))).toBe(true);
    const gift = await executeTool('searchKnowledgeBase', { query: 'gift wrapping cost' }, { user: null });
    expect(gift.passages[0].text).toMatch(/₹49/);
    await api().post(`/api/v1/admin/knowledge/documents/${doc.body.data._id}/reindex`).set(auth(admin)).expect(200);
  });

  test('AI config never returns provider API keys', async () => {
    const admin = await staffToken();
    const put = await api().put('/api/v1/admin/ai/config').set(auth(admin)).send({ apiKey: 'sk-secret-value-123456', provider: 'none' });
    expect(JSON.stringify(put.body)).not.toContain('sk-secret');
    expect(put.body.data.hasApiKey).toBe(true);
    const get = await api().get('/api/v1/admin/ai/config').set(auth(admin));
    expect(JSON.stringify(get.body)).not.toContain('sk-secret');
    await api().put('/api/v1/admin/ai/config').set(auth(admin)).send({ clearApiKey: true }).expect(200);
  });

  test('provider failure falls back gracefully', async () => {
    const admin = await staffToken();
    await api().put('/api/v1/admin/ai/config').set(auth(admin)).send({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9', model: 'none', apiKey: 'x-test' }).expect(200);
    const r = await api().post('/api/v1/ai/chat').set('X-Guest-Id', `guest-${crypto.randomUUID()}`).send({ message: 'show black t-shirts' });
    expect(r.status).toBe(200);
    expect(r.body.data.message.engine).toBe('fallback');
    expect(r.body.data.message.products.length).toBeGreaterThan(0);
    await api().put('/api/v1/admin/ai/config').set(auth(admin)).send({ provider: 'none', clearApiKey: true }).expect(200);
  });
});
