'use strict';
const crypto = require('crypto');
const logger = require('../../config/logger');
const AIMessage = require('../../models/AIMessage');
const AIUsageLog = require('../../models/AIUsageLog');
const AnalyticsEvent = require('../../models/AnalyticsEvent');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const ApiError = require('../../utils/ApiError');
const { formatINR } = require('../../utils/money');
const { getProviders } = require('../providers');
const memory = require('../memory/conversationMemory');
const { executeTool, definitions, tools } = require('../tools');
const { detect } = require('../voice/ruleIntentEngine');
const filterState = require('../voice/filterState');
const { buildNavigation } = require('../voice/navigation');
const { buildSystemPrompt } = require('../prompts/systemPrompt');
const retrievalService = require('../rag/retrievalService');
const { getVocabulary } = require('../../services/catalogVocabulary');

const MAX_TOOL_ROUNDS = 4;
const SUGGESTED = ['Show me running shoes under ₹3,000', 'What is your return policy?', 'Where is my order?', 'Suggest a gift under ₹2,000'];

async function checkRateLimit(cfg, { user, guestId }) {
  const windowMs = (cfg.rateLimit?.windowSeconds || 60) * 1000;
  const max = cfg.rateLimit?.maxRequests || 20;
  const since = new Date(Date.now() - windowMs);
  const AIConversation = require('../../models/AIConversation');
  const convs = await AIConversation.find(user ? { user: user.id } : { guestId }).select('_id').sort({ lastMessageAt: -1 }).limit(20).lean();
  const n = await AIMessage.countDocuments({ conversation: { $in: convs.map((c) => c._id) }, role: 'user', createdAt: { $gte: since } });
  if (n >= max) throw ApiError.tooMany('You are sending messages too quickly. Please wait a moment.');
}

function emptyResult() {
  return { content: '', products: [], comparison: null, actions: [], quickReplies: [], sources: [], toolCalls: [], engine: 'rule-based', unanswered: false, usage: {}, retrieval: null };
}

/** Merges a tool result's structured payload into the response. Product cards only ever come from tools. */
function absorb(result, name, out) {
  out.toolCalls.push({ name, success: Boolean(result.success) });
  if (result.products?.length) out.products = result.products;
  if (result.comparison) out.comparison = result.comparison;
  if (result.passages) out.sources = result.passages.map((p) => ({ documentId: p.documentId, title: p.title, score: p.score }));
  if (result.requiresAuth) out.actions.push({ type: 'REQUIRE_AUTH', navigation: buildNavigation('login') });
  if (result.requiresConfirmation) out.actions.push({ type: 'CONFIRM', prompt: result.confirmationPrompt });
  if (result.cart) out.actions.push({ type: 'CART_UPDATED', cart: result.cart });
  if (['APPLY_FILTERS', 'REMOVE_FILTERS', 'CLEAR_FILTERS', 'SORT_PRODUCTS'].includes(result.action)) {
    out.actions.push({ type: result.action, filters: result.filters, resultCount: result.resultCount, navigation: result.navigation });
    out.filters = result.filters;
  } else if (name === 'searchProducts' && result.success) {
    out.actions.push({ type: 'VIEW_RESULTS', filters: result.appliedFilters, resultCount: result.resultCount, navigation: result.navigation });
    out.filters = result.appliedFilters;
  } else if (result.navigation && ['NAVIGATE', 'HUMAN_SUPPORT'].includes(result.action)) {
    out.actions.push({ type: 'NAVIGATE', navigation: result.navigation });
  }
  if (result.action === 'ADD_TO_WISHLIST') out.actions.push({ type: 'WISHLIST_UPDATED' });
}

const truncate = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'do', 'does', 'i', 'my', 'me', 'you', 'your', 'to', 'of', 'for', 'and', 'or', 'in', 'on', 'what', 'how', 'can', 'it', 'have', 'with', 'be', 'this', 'that', 'there', 'any', 'between', 'many', 'much', 'long', 'soon', 'when', 'will', 'get', 'take']);
const stem = (w) => w.replace(/ies$/, 'y').replace(/(ing|ed)$/, '').replace(/s$/, '');
const terms = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem));

/**
 * Extractive answer for the no-LLM path: picks the sentences from the top retrieved passages that
 * best overlap the question (boosting sentences with numbers for "how many / how long / when"),
 * keeping them in source order. Only retrieved text is quoted — nothing is invented.
 */
function extractAnswer(question, passages, maxChars = 500) {
  const q = terms(question);
  const wantsNumber = /\b(how (many|much|long|soon)|when|within|cost|price|fee|charge)\b/i.test(question);
  const units = [...q].filter((w) => /^(day|hour|week|month|business|rs|rupee|percent|item)$/.test(w));
  const scored = [];
  passages.slice(0, 3).forEach((p, pi) => {
    const body = p.text.replace(/^[^:]+:\s*/, '');
    body.split(/(?<=[.!?])\s+/).forEach((sentence, si) => {
      const t = terms(sentence);
      let score = q.size ? [...q].filter((w) => t.has(w)).length / q.size : 0;
      if (wantsNumber) {
        // A number followed by a unit the question asks about ("7 days" for "how many days") is a strong signal.
        const numUnits = [...sentence.toLowerCase().matchAll(/(?:₹\s*)?\d[\d,.]*\s*(?:to\s+\d+\s*)?([a-z]+)/g)].map((m) => stem(m[1]));
        if (units.length ? numUnits.some((u) => units.includes(u)) : /\d/.test(sentence)) score += 0.35;
      }
      score += (p.score || 0) * 0.5 - pi * 0.05;
      scored.push({ sentence: sentence.trim(), score, title: p.title, order: pi * 1000 + si });
    });
  });
  const best = scored.filter((s) => s.sentence.length > 15).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!best.length) return null;
  const top = best[0];
  const picked = best.filter((s) => s.title === top.title && s.score >= top.score * 0.6).sort((a, b) => a.order - b.order);
  return { title: top.title, text: truncate(picked.map((s) => s.sentence).join(' '), maxChars) };
}

/** Deterministic engine: maps the detected intent to tools and composes a factual reply from their data. */
async function runRuleBased(action, ctx, message, out) {
  const vocab = await getVocabulary();
  const run = async (name, args) => { const r = await executeTool(name, args, ctx); absorb(r, name, out); return r; };
  const refArgs = (ref) => (ref?.ref === 'index' ? { index: ref.index } : ref?.ref === 'id' ? { productId: ref.id } : {});

  switch (action.intent) {
    case 'GREETING':
    case 'HELP':
      out.content = `Hi${ctx.user ? ` ${ctx.user.name.split(' ')[0]}` : ''}! I can find products by budget, brand, size or colour, compare items, add things to your cart, track your orders and answer questions about shipping, returns and payments.`;
      out.quickReplies = SUGGESTED;
      return;
    case 'SEARCH_PRODUCTS':
    case 'APPLY_FILTERS':
    case 'SORT_PRODUCTS': {
      const base = action.intent === 'SEARCH_PRODUCTS' ? {} : (ctx.filters || {});
      const merged = filterState.merge(base, action.filterPatch || {}, { additive: action.entities?.additive, vocab });
      const { filters, problems } = filterState.validateAgainstCatalog(merged, vocab);
      const r = await run('searchProducts', { query: filters.q, category: filters.category, subcategory: filters.subcategory, brand: filters.brand, color: filters.color, size: filters.size, material: filters.material, gender: filters.gender, minPrice: filters.minPrice, maxPrice: filters.maxPrice, minRating: filters.minRating, minDiscount: filters.minDiscount, inStock: filters.inStock, sort: filters.sort === 'relevance' ? undefined : filters.sort, limit: 6 });
      const problemText = problems.length ? `${problems.map((p) => p.reason).join('. ')}. ` : '';
      if (!r.resultCount) {
        out.content = `${problemText}I couldn't find any ${r.description}. Try widening the budget or removing a filter.`;
        out.quickReplies = ['Remove all filters', 'Show popular products'];
      } else {
        const prefix = action.entities?.occasion ? 'Here are some popular gift ideas' : 'Here are';
        out.content = `${problemText}${prefix} ${r.resultCount > 6 ? `the top picks from ${r.resultCount}` : r.resultCount} ${r.description}.${r.relaxed ? ' (I matched your filters but not every word of your search.)' : ''}`;
        out.quickReplies = ['Sort by lowest price', 'Show top rated', r.products.length >= 2 ? 'Compare the first two' : null, filters.maxPrice ? null : 'Under ₹2,000'].filter(Boolean);
      }
      return;
    }
    case 'REMOVE_FILTERS':
    case 'CLEAR_FILTERS': {
      let r;
      if (action.intent === 'CLEAR_FILTERS') r = await run('clearFilters', {});
      else {
        const next = filterState.remove(ctx.filters || {}, action.removeFilters || [], action.removeValues || []);
        r = await tools.updateFilters.finish(next, ctx, 'REMOVE_FILTERS');
        absorb(r, 'updateFilters', out);
      }
      out.content = `Done. Now showing ${r.resultCount} ${r.description}.`;
      return;
    }
    case 'COMPARE_PRODUCTS': {
      const list = ctx.visibleProductIds?.length ? ctx.visibleProductIds : ctx.lastProductIds || [];
      let ids = (action.products || []).map((p) => (p.ref === 'index' ? list[p.index < 0 ? list.length + p.index : p.index] : p.id)).filter(Boolean).map(String);
      if (ids.length < 2) ids = list.slice(0, 2).map(String);
      if (ids.length < 2) { out.content = 'Show me some products first and tell me which ones to compare (for example "compare the first two").'; return; }
      const r = await run('compareProducts', { productIds: ids });
      if (!r.success) { out.content = r.error; return; }
      const { cheapest, bestRated } = r.comparison.facts;
      const focus = action.entities?.focus;
      if (focus === 'price') out.content = `${cheapest.name} is cheaper at ${formatINR(cheapest.price)}.`;
      else if (focus === 'rating') out.content = bestRated ? `${bestRated.name} has the better rating (${bestRated.rating}★).` : 'None of these products have ratings yet.';
      else out.content = `Here's a side-by-side comparison. ${cheapest.name} is the most affordable at ${formatINR(cheapest.price)}${bestRated ? `, and ${bestRated.name} is the best rated at ${bestRated.rating}★` : ''}.`;
      out.quickReplies = ['Add the first one to cart', 'Add the second one to cart'];
      return;
    }
    case 'PRODUCT_DETAILS': {
      const r = await run('getProductDetails', refArgs(action.product));
      if (!r.success) { out.content = r.error; return; }
      const p = r.product;
      out.products = [p];
      const attrs = Object.entries(p.attributes).slice(0, 5).map(([k, v]) => `${k}: ${v}`).join(', ');
      out.content = `${p.name} by ${p.brand} costs ${formatINR(p.price)}${p.discountPercent ? ` (${p.discountPercent}% off)` : ''}. ${attrs ? `Key details — ${attrs}. ` : ''}${p.sizes?.length ? `Sizes: ${p.sizes.join(', ')}. ` : ''}${p.inStock ? 'In stock' : 'Currently out of stock'}, with ${p.returnPolicyDays}-day returns.`;
      if (action.entities?.open) out.actions.push({ type: 'NAVIGATE', navigation: r.navigation });
      out.quickReplies = ['Add to cart', 'Show similar products'];
      return;
    }
    case 'ADD_TO_CART': {
      const r = await run('addToCart', { ...refArgs(action.product), quantity: action.quantity || 1, size: action.variant?.size, color: action.variant?.color });
      out.content = r.success ? r.message : r.error;
      if (r.needsVariant) {
        out.pending = { type: 'variant', productId: r.productId, quantity: action.quantity || 1 };
        out.quickReplies = [...new Set(r.options.map((o) => o.size || o.color).filter(Boolean))].slice(0, 6);
      }
      if (r.success) out.quickReplies = ['View cart', 'Checkout'];
      return;
    }
    case 'REMOVE_FROM_CART': {
      const r = await run('removeFromCart', { ...refArgs(action.product), confirmed: false });
      out.content = r.success ? r.message : (r.confirmationPrompt || r.error);
      if (r.requiresConfirmation) { out.pending = { type: 'confirm', tool: 'removeFromCart', args: r.pending.args }; out.quickReplies = ['Yes', 'No']; }
      return;
    }
    case 'UPDATE_CART_QUANTITY': {
      const r = await run('updateCartQuantity', { ...refArgs(action.product), quantity: action.quantity });
      out.content = r.success ? r.message : r.error;
      return;
    }
    case 'ADD_TO_WISHLIST': {
      const r = await run('addToWishlist', refArgs(action.product));
      out.content = r.success ? r.message : r.error;
      return;
    }
    case 'GET_CART': {
      const r = await run('getCart', {});
      if (!r.success) { out.content = r.error; return; }
      out.content = r.cart.items.length ? `You have ${r.cart.totals.itemCount} item(s) in your cart. Total: ${formatINR(r.cart.totals.total)}.` : 'Your cart is empty.';
      out.actions.push({ type: 'NAVIGATE', navigation: r.navigation });
      return;
    }
    case 'GET_ORDER_STATUS':
    case 'LIST_ORDERS': {
      const r = await run('getOrderStatus', { orderNumber: action.orderNumber });
      if (!r.success) { out.content = r.error; if (r.requiresAuth) out.quickReplies = []; return; }
      const [o] = r.orders;
      const status = o.status.replace(/_/g, ' ');
      out.content = action.intent === 'LIST_ORDERS'
        ? `Your recent orders: ${r.orders.map((x) => `${x.orderNumber} (${x.status.replace(/_/g, ' ')}, ${formatINR(x.total)})`).join('; ')}.`
        : `Order ${o.orderNumber} is ${status}.${o.carrier ? ` It is with ${o.carrier}${o.trackingNumber ? ` (tracking ${o.trackingNumber})` : ''}.` : ''}${o.estimatedDelivery && !['delivered', 'cancelled'].includes(o.status) ? ` Expected by ${new Date(o.estimatedDelivery).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.` : ''}`;
      out.actions.push({ type: 'NAVIGATE', navigation: action.intent === 'LIST_ORDERS' ? buildNavigation('orders') : r.navigation });
      return;
    }
    case 'RETURN_ELIGIBILITY': {
      const kb = await run('searchKnowledgeBase', { query: 'return policy eligibility window how to return' });
      let specific = '';
      const pid = ctx.focusedProductId;
      if (pid) {
        const p = await Product.findById(pid).select('name returnPolicyDays').lean();
        if (p) {
          specific = p.returnPolicyDays ? `${p.name} can be returned within ${p.returnPolicyDays} days of delivery. ` : `${p.name} is not returnable. `;
          if (ctx.user) {
            const o = await Order.findOne({ user: ctx.user.id, 'items.product': pid, status: 'delivered' }).sort({ deliveredAt: -1 }).lean();
            if (o?.deliveredAt) {
              const left = Math.ceil((o.deliveredAt.getTime() + p.returnPolicyDays * 86400000 - Date.now()) / 86400000);
              specific += left > 0 ? `Your order ${o.orderNumber} is still eligible for ${left} more day(s). ` : `The return window for your order ${o.orderNumber} has closed. `;
            }
          }
        }
      }
      out.content = `${specific}${kb.found ? (extractAnswer(message, kb.passages, 450)?.text || truncate(kb.passages[0].text.replace(/^[^:]+:\s*/, ''), 450)) : 'Most items can be returned within 7 days of delivery from your orders page.'}`;
      return;
    }
    case 'KNOWLEDGE_QUESTION': {
      const r = await run('searchKnowledgeBase', { query: action.question || message });
      if (!r.found) {
        out.unanswered = true;
        out.content = "I couldn't find that in our help documents. Would you like me to connect you with our support team?";
        out.quickReplies = ['Talk to support'];
        return;
      }
      const best = r.passages[0];
      const ans = extractAnswer(action.question || message, r.passages, 600);
      out.content = ans ? `From our ${ans.title}: ${ans.text}` : `From our ${best.title}: ${truncate(best.text.replace(/^[^:]+:\s*/, ''), 600)}`;
      return;
    }
    case 'HUMAN_SUPPORT': {
      const r = await run('contactHumanSupport', { summary: (action.question || message).slice(0, 500) });
      out.content = r.success ? r.message : r.error;
      return;
    }
    case 'NAVIGATE': {
      const r = await run('navigateToPage', { target: action.navigation.target });
      out.content = r.success ? `Opening your ${action.navigation.target.replace(/-/g, ' ')}.` : r.error;
      return;
    }
    case 'SHOW_SIMILAR': {
      const r = await run('getRecommendations', refArgs(action.product?.ref === 'focused' && !ctx.focusedProductId ? null : action.product));
      out.content = r.products?.length ? (r.basis === 'similar_products' ? 'Here are similar products.' : 'Here are some popular picks.') : 'I could not find similar products.';
      return;
    }
    case 'CHECKOUT': {
      out.content = ctx.focusedProductId ? 'Do you want me to add this product to your cart and proceed to checkout?' : 'Do you want to proceed to checkout with the items in your cart?';
      out.pending = { type: 'confirm', tool: 'checkout', args: { productId: ctx.focusedProductId ? String(ctx.focusedProductId) : undefined } };
      out.quickReplies = ['Yes', 'No'];
      return;
    }
    default: {
      // Unknown: try the knowledge base, then a catalog search with the raw text.
      const kb = await executeTool('searchKnowledgeBase', { query: message.slice(0, 300) }, ctx);
      if (kb.found && kb.passages[0].score > 0.35) { absorb(kb, 'searchKnowledgeBase', out); out.content = `From our ${kb.passages[0].title}: ${truncate(kb.passages[0].text.replace(/^[^:]+:\s*/, ''), 500)}`; return; }
      const s = await executeTool('searchProducts', { query: message.slice(0, 200), limit: 6 }, ctx);
      if (s.resultCount) { absorb(s, 'searchProducts', out); out.content = `Here are ${s.resultCount} products matching "${truncate(message, 60)}".`; return; }
      out.unanswered = true;
      out.content = "I'm not sure how to help with that. I can search products, compare items, manage your cart, track orders or answer policy questions.";
      out.quickReplies = SUGGESTED;
    }
  }
}

/** Executes a pending confirmed action (from a previous turn). */
async function runPending(pending, ctx, out) {
  if (pending.tool === 'removeFromCart') {
    const r = await executeTool('removeFromCart', { ...pending.args, confirmed: true }, ctx);
    absorb(r, 'removeFromCart', out);
    out.content = r.success ? r.message : r.error;
  } else if (pending.tool === 'checkout') {
    if (pending.args?.productId) {
      const r = await executeTool('addToCart', { productId: pending.args.productId, quantity: 1 }, ctx);
      absorb(r, 'addToCart', out);
      if (!r.success && !/maximum|available/.test(r.error || '')) { out.content = r.error; return; }
    }
    out.actions.push({ type: 'NAVIGATE', navigation: buildNavigation('checkout') });
    out.content = 'Taking you to checkout. Review your order there — nothing is placed until you confirm and pay.';
  }
}

/** LLM path with tool calling. Throws on provider failure so the caller can fall back. */
async function runLLM(provider, cfg, ctx, message, out, { onEvent, stream, ragContext }) {
  const history = await memory.recentTurns(ctx.conversationId, 10);
  const uiContext = { route: ctx.route, filters: ctx.filters, focusedProductId: ctx.focusedProductId, visibleProductIds: (ctx.visibleProductIds || []).slice(0, 12) };
  const system = buildSystemPrompt({ personality: cfg.personality, adminPrompt: cfg.systemPrompt, user: ctx.user, uiContext });
  const messages = [{ role: 'system', content: system }];
  if (ragContext) messages.push({ role: 'system', content: ragContext });
  messages.push(...history.slice(0, -1), { role: 'user', content: message });
  const tools = definitions();
  let usage = { inputTokens: 0, outputTokens: 0 };
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    // eslint-disable-next-line no-await-in-loop
    const r = await provider.generateResponse({ messages, tools, temperature: cfg.temperature, maxTokens: cfg.maxOutputTokens });
    usage = { inputTokens: usage.inputTokens + (r.usage.inputTokens || 0), outputTokens: usage.outputTokens + (r.usage.outputTokens || 0) };
    if (!r.toolCalls.length) {
      out.content = r.content;
      out.usage = usage;
      if (stream && r.content) onEvent?.('delta', { text: r.content });
      return;
    }
    messages.push({ role: 'assistant', content: r.content || null, tool_calls: r.toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) } })) });
    for (const tc of r.toolCalls) {
      onEvent?.('status', { tool: tc.name });
      const args = { ...(tc.arguments || {}) };
      if (tc.name === 'removeFromCart') args.confirmed = false; // the model can never self-confirm a sensitive action
      // eslint-disable-next-line no-await-in-loop
      const result = await executeTool(tc.name, args, ctx);
      absorb(result, tc.name, out);
      if (result.requiresConfirmation) out.pending = { type: 'confirm', tool: result.pending.tool, args: result.pending.args };
      if (result.needsVariant) out.pending = { type: 'variant', productId: result.productId, quantity: args.quantity || 1 };
      // Give the model compact data (no huge payloads).
      const compact = JSON.stringify({ ...result, navigation: undefined, products: result.products?.map((p) => ({ id: p.id, name: p.name, brand: p.brand, price: p.price, rating: p.rating, inStock: p.inStock })) }).slice(0, 6000);
      messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: compact });
    }
    if (stream && round >= 0) {
      // After tools ran, stream the final grounded answer token-by-token.
      // eslint-disable-next-line no-await-in-loop
      const s = await provider.streamResponse({ messages: [...messages, { role: 'system', content: 'Now answer the customer using only the tool results above.' }], temperature: cfg.temperature, maxTokens: cfg.maxOutputTokens }, (d) => onEvent?.('delta', { text: d }));
      out.content = s.content;
      out.usage = { inputTokens: usage.inputTokens + (s.usage.inputTokens || 0), outputTokens: usage.outputTokens + (s.usage.outputTokens || 0) };
      return;
    }
  }
  out.usage = usage;
  if (!out.content) out.content = 'Here is what I found.';
}

/**
 * Main entry for chat (web + mobile). Persists messages, runs the LLM (if configured) or the
 * deterministic engine, records usage and returns structured UI payloads.
 */
async function chat({ user, guestId, conversationId, message, channel = 'web', uiContext = {}, onEvent, stream = false }) {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const { cfg, providers } = await getProviders();
  if (cfg.enabled === false) throw ApiError.unavailable('The AI assistant is currently disabled');
  await checkRateLimit(cfg, { user, guestId });
  const text = String(message).slice(0, 2000);
  const { conversation, isNew } = await memory.getOrCreate({ conversationId, user, guestId, channel });
  onEvent?.('meta', { conversationId: conversation._id, requestId });
  await AIMessage.create({ conversation: conversation._id, role: 'user', content: text });
  if (isNew) {
    conversation.title = text.slice(0, 60);
    AnalyticsEvent.create({ event: 'ai_conversation_started', user: user?.id, platform: channel === 'mobile' ? 'mobile' : 'web', properties: { channel } }).catch(() => {});
  }

  const stored = conversation.context || {};
  const ctx = {
    user, guestId, conversationId: conversation._id, route: uiContext.route,
    filters: uiContext.filters ? filterState.fromClient(uiContext.filters) : (stored.filters || {}),
    focusedProductId: uiContext.focusedProductId || stored.focusedProductId,
    visibleProductIds: uiContext.visibleProductIds?.length ? uiContext.visibleProductIds : (stored.lastProductIds || []).map(String),
    lastProductIds: (stored.lastProductIds || []).map(String),
    ragConfig: cfg.rag,
  };
  const vocab = await getVocabulary();
  const action = detect(text, { ...ctx, onListing: /^\/products\/?(\?|$)/.test(uiContext.route || '') }, vocab);
  const out = emptyResult();
  out.intent = action.intent;
  const pending = stored.pendingConfirmation;

  try {
    if (pending && action.intent === 'CONFIRM' && pending.type === 'confirm') {
      await runPending(pending, ctx, out);
    } else if (pending && action.intent === 'CANCEL') {
      out.content = "Okay, I won't do that.";
    } else if (pending?.type === 'variant' && /^\s*(size\s+)?[a-z0-9 ]{1,15}\s*$/i.test(text) && action.intent !== 'SEARCH_PRODUCTS') {
      const r = await executeTool('addToCart', { productId: String(pending.productId), quantity: pending.quantity || 1, size: text.replace(/size/i, '').trim().toUpperCase(), color: undefined }, ctx);
      const r2 = r.success ? r : await executeTool('addToCart', { productId: String(pending.productId), quantity: pending.quantity || 1, color: text.trim() }, ctx);
      absorb(r2, 'addToCart', out);
      out.content = r2.success ? r2.message : r2.error;
    } else {
      let done = false;
      const ragContext = ['KNOWLEDGE_QUESTION', 'RETURN_ELIGIBILITY'].includes(action.intent) && cfg.rag?.enabled !== false
        ? await retrievalService.retrieve(action.question || text, { user, topK: cfg.rag?.topK, minScore: cfg.rag?.minScore, collections: cfg.rag?.collections }).then((r) => { out.retrieval = r; out.sources = r.chunks.map((c) => ({ documentId: c.documentId, title: c.title, score: c.score })); return retrievalService.buildContext(r.chunks); })
        : null;
      for (const provider of providers) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await runLLM(provider, cfg, ctx, text, out, { onEvent, stream, ragContext });
          out.engine = 'llm';
          out.provider = provider.name;
          out.model = provider.model;
          done = true;
          break;
        } catch (err) {
          logger.warn({ provider: provider.name, err: err.message }, 'LLM provider failed; trying fallback');
          out.providerError = err.message.slice(0, 300);
        }
      }
      if (!done) {
        const fresh = emptyResult();
        fresh.sources = out.sources; fresh.retrieval = out.retrieval; fresh.intent = out.intent;
        Object.assign(out, fresh);
        await runRuleBased(action, ctx, text, out);
        out.engine = providers.length ? 'fallback' : 'rule-based';
        if (stream) onEvent?.('delta', { text: out.content });
      }
    }
  } catch (err) {
    logger.error({ err: err.message, stack: err.stack }, 'Assistant failure');
    out.content = cfg.fallbackResponse || "I'm having trouble right now. Please try again, or contact support.";
    out.engine = 'fallback';
    out.error = err.message;
    if (stream) onEvent?.('delta', { text: out.content });
  }

  const assistant = await AIMessage.create({
    conversation: conversation._id, role: 'assistant', content: out.content, products: out.products, comparison: out.comparison,
    actions: out.actions, quickReplies: out.quickReplies, sources: out.sources, toolCalls: out.toolCalls, intent: out.intent,
    engine: out.engine, unanswered: out.unanswered,
  });

  conversation.context = {
    ...stored,
    lastProductIds: out.products.length ? out.products.map((p) => p.id || p._id).filter(Boolean) : stored.lastProductIds,
    focusedProductId: uiContext.focusedProductId || (out.products.length === 1 ? out.products[0].id : stored.focusedProductId),
    filters: out.filters || ctx.filters,
    pendingConfirmation: out.pending || null,
  };
  conversation.markModified('context');
  conversation.messageCount += 2;
  conversation.lastMessageAt = new Date();
  if (out.toolCalls.some((t) => t.name === 'contactHumanSupport' && t.success)) conversation.escalated = true;
  await conversation.save();

  const costIn = (cfg.costPer1kInputTokens || 0) * ((out.usage.inputTokens || 0) / 1000);
  const costOut = (cfg.costPer1kOutputTokens || 0) * ((out.usage.outputTokens || 0) / 1000);
  AIUsageLog.create({
    requestId, user: user?.id, conversation: conversation._id, kind: 'chat', provider: out.provider || 'none', model: out.model, engine: out.engine,
    intent: out.intent, inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, estimatedCostUsd: costIn + costOut || undefined,
    latencyMs: Date.now() - started, retrievalMs: out.retrieval?.retrievalMs, retrievedDocumentIds: (out.retrieval?.chunks || []).map((c) => c.documentId),
    toolsUsed: out.toolCalls.map((t) => t.name), success: !out.error, error: out.error || out.providerError,
  }).catch(() => {});

  const result = { conversationId: conversation._id, message: assistant.toObject(), requestId };
  onEvent?.('final', result);
  return result;
}

async function feedback(user, guestId, { messageId, rating, comment }) {
  const msg = await AIMessage.findById(messageId);
  if (!msg || msg.role !== 'assistant') throw ApiError.notFound('Message not found');
  await memory.getOrCreate({ conversationId: String(msg.conversation), user, guestId }); // ownership
  msg.feedback = { rating, comment: comment?.slice(0, 500) };
  await msg.save();
  return { ok: true };
}

async function health() {
  const { cfg, providers } = await getProviders();
  const checks = await Promise.all(providers.map(async (p) => ({ provider: p.name, model: p.model, ...(await p.healthCheck()) })));
  const { getEmbedder } = require('../embeddings');
  const e = getEmbedder();
  return { enabled: cfg.enabled !== false, voiceEnabled: cfg.voiceEnabled !== false, engine: providers.length ? 'llm' : 'rule-based', providers: checks, embeddings: { provider: e.name, model: e.model }, ragEnabled: cfg.rag?.enabled !== false };
}

module.exports = { chat, feedback, health, runRuleBased, SUGGESTED };
