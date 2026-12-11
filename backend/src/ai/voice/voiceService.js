'use strict';
const env = require('../../config/env');
const logger = require('../../config/logger');
const VoiceCommandLog = require('../../models/VoiceCommandLog');
const AnalyticsEvent = require('../../models/AnalyticsEvent');
const ApiError = require('../../utils/ApiError');
const { getVocabulary } = require('../../services/catalogVocabulary');
const productSearchService = require('../../services/productSearchService');
const { getProviders } = require('../providers');
const { detect } = require('./ruleIntentEngine');
const { actionSchema, INTENTS, SORTS, RISK } = require('./intentSchema');
const { buildNavigation, TARGETS } = require('./navigation');
const filterState = require('./filterState');
const { executeTool, tools } = require('../tools');
const { voiceIntentPrompt } = require('../prompts/systemPrompt');
const shoppingAgent = require('../agents/shoppingAgent');
const { formatINR } = require('../../utils/money');

/**
 * Voice pipeline:
 *   speech -> (client STT or /transcribe) -> normalise -> intent detection -> entity extraction
 *   -> structured action -> schema + catalog validation -> merged filter state + backend result count
 *   -> client executes allowlisted navigation/filter action (or /voice/execute for cart actions)
 *   -> spoken/written confirmation.
 */

/** Optional LLM interpretation for commands the rule engine is unsure about. Output is schema-validated. */
async function llmInterpret(transcript, vocab) {
  const { providers } = await getProviders();
  if (!providers.length) return null;
  const prompt = voiceIntentPrompt({ intents: INTENTS, sorts: SORTS, targets: Object.keys(TARGETS), categories: vocab.categories.map((c) => c.slug), brands: vocab.brands.map((b) => b.slug) });
  for (const p of providers) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await p.generateResponse({ messages: [{ role: 'system', content: prompt }, { role: 'user', content: transcript.slice(0, 300) }], temperature: 0, maxTokens: 300, json: true });
      const json = JSON.parse(r.content.replace(/^```(json)?|```$/g, '').trim());
      const parsed = actionSchema.safeParse({ entities: {}, ...json, requiresConfirmation: Boolean(json.requiresConfirmation) });
      if (parsed.success) return { ...parsed.data, engine: 'llm' };
      logger.debug({ issues: parsed.error.issues.slice(0, 3) }, 'LLM voice output rejected by schema');
    } catch (e) {
      logger.warn({ provider: p.name, err: e.message }, 'LLM voice interpretation failed');
    }
  }
  return null;
}

function resolveProduct(ref, context) {
  if (!ref) return null;
  if (ref.ref === 'id') return ref.id;
  if (ref.ref === 'index') {
    const list = context.visibleProductIds || [];
    const i = ref.index < 0 ? list.length + ref.index : ref.index;
    return list[i] || null;
  }
  return context.focusedProductId || null;
}

/**
 * Interprets a transcript against the current client context and returns a validated action.
 * Read-only actions (navigate/search/filter/sort) come back with the final filter state, the
 * route to open and the real backend result count, so the UI, URL and results stay in sync.
 */
async function interpret({ transcript, context = {}, user, platform = 'web', sessionId }) {
  const started = Date.now();
  const cfg = (await getProviders()).cfg;
  if (cfg.voiceEnabled === false) throw ApiError.unavailable('Voice commands are currently disabled');
  const vocab = await getVocabulary();
  const text = String(transcript || '').trim().slice(0, 300);
  if (!text) throw ApiError.badRequest('Transcript is empty');
  const current = filterState.fromClient(context.filters || {});
  const onListing = context.route ? /^\/products\/?(\?|$)/.test(context.route) || context.route === '/products' : Boolean(Object.keys(current).length);
  const ctx = { ...context, filters: current, onListing };

  let action = detect(text, ctx, vocab);
  let engine = 'rule-based';
  if ((action.intent === 'UNKNOWN' || action.confidence < 0.5) && action.intent !== 'KNOWLEDGE_QUESTION') {
    const llm = await llmInterpret(text, vocab);
    if (llm && llm.intent !== 'UNKNOWN') { action = llm; engine = 'llm'; }
  }
  const parsed = actionSchema.safeParse({ ...action, entities: { ...(action.entities || {}), corrections: undefined } });
  if (!parsed.success) {
    await VoiceCommandLog.create({ user: user?.id, sessionId, platform, transcript: text, intent: action.intent, engine, valid: false, error: 'schema', latencyMs: Date.now() - started }).catch(() => {});
    return { success: false, intent: 'UNKNOWN', message: "Sorry, I couldn't understand that command. You can type it instead." };
  }
  const a = parsed.data;
  const result = { success: true, intent: a.intent, engine, transcript: text, risk: RISK[a.intent], requiresConfirmation: a.requiresConfirmation || RISK[a.intent] === 'sensitive' };

  switch (a.intent) {
    case 'SEARCH_PRODUCTS':
    case 'APPLY_FILTERS':
    case 'SORT_PRODUCTS':
    case 'REMOVE_FILTERS':
    case 'CLEAR_FILTERS': {
      let next;
      if (a.intent === 'SEARCH_PRODUCTS') next = filterState.merge({}, a.filterPatch || {}, { vocab });
      else if (a.intent === 'APPLY_FILTERS' || a.intent === 'SORT_PRODUCTS') next = filterState.merge(current, a.filterPatch || {}, { additive: a.entities?.additive, vocab });
      else if (a.intent === 'REMOVE_FILTERS') next = filterState.remove(current, a.removeFilters || [], a.removeValues || []);
      else next = {};
      const { filters, problems } = filterState.validateAgainstCatalog(next, vocab);
      const search = await productSearchService.search(filters, { page: 1, limit: 1, userId: user?.id, source: 'voice', log: Boolean(filters.q) });
      const removedKeys = a.removeFilters || [];
      const notApplied = removedKeys.filter((k) => (k === 'price' ? current.minPrice === undefined && current.maxPrice === undefined : current[k] === undefined));
      result.action = a.intent === 'SEARCH_PRODUCTS' ? 'APPLY_FILTERS' : a.intent;
      result.data = { filters, resultCount: search.pagination.total, problems };
      result.navigation = buildNavigation('product-listing', {}, filters);
      const desc = filterState.describe(filters, vocab);
      if (a.intent === 'CLEAR_FILTERS') result.message = `Cleared all filters. Showing ${search.pagination.total} products.`;
      else if (a.intent === 'REMOVE_FILTERS' && notApplied.length === removedKeys.length && removedKeys.length) result.message = `There was no ${removedKeys.join(' or ')} filter to remove. Showing ${search.pagination.total} ${desc}.`;
      else result.message = `${problems.length ? `${problems.map((p) => p.reason).join('. ')}. ` : ''}Showing ${search.pagination.total} ${desc}.`;
      if (!search.pagination.total) result.message = `${problems.length ? `${problems.map((p) => p.reason).join('. ')}. ` : ''}No ${desc} found. Try removing a filter.`;
      result.success = problems.length === 0 || search.pagination.total > 0;
      break;
    }
    case 'NAVIGATE':
    case 'LIST_ORDERS': {
      const target = a.navigation?.target || 'orders';
      const needsAuth = ['orders', 'wishlist', 'profile', 'addresses', 'notifications', 'returns'].includes(target);
      if (needsAuth && !user) { result.navigation = buildNavigation('login'); result.message = 'Please sign in first.'; result.action = 'NAVIGATE'; result.requiresAuth = true; break; }
      result.action = 'NAVIGATE';
      result.navigation = buildNavigation(target);
      result.message = `Opening ${target === 'home' ? 'the home page' : `your ${target.replace(/-/g, ' ')}`}.`;
      break;
    }
    case 'ADD_TO_CART':
    case 'REMOVE_FROM_CART':
    case 'UPDATE_CART_QUANTITY':
    case 'ADD_TO_WISHLIST':
    case 'SHOW_SIMILAR':
    case 'PRODUCT_DETAILS':
    case 'CHECKOUT': {
      const productId = resolveProduct(a.product, context);
      if (!productId && a.intent !== 'CHECKOUT') {
        result.success = false;
        result.needsClarification = true;
        result.message = context.visibleProductIds?.length ? 'Which product do you mean? Say for example "the first one" or open the product.' : 'Please open a product first, then tell me what to do with it.';
        break;
      }
      result.action = a.intent;
      result.payload = { productId, quantity: a.quantity, variant: a.variant };
      if (a.intent === 'SHOW_SIMILAR' || a.intent === 'PRODUCT_DETAILS') {
        const r = await executeTool(a.intent === 'SHOW_SIMILAR' ? 'getRecommendations' : 'getProductDetails', { productId }, { user, visibleProductIds: [] });
        if (a.intent === 'PRODUCT_DETAILS' && r.success) { result.navigation = r.navigation; result.message = `Opening ${r.product.name}.`; result.action = 'NAVIGATE'; }
        if (a.intent === 'SHOW_SIMILAR') { result.data = { products: r.products }; result.message = r.products?.length ? `Here are ${r.products.length} similar products.` : 'No similar products found.'; }
        break;
      }
      if (result.requiresConfirmation) {
        result.confirmationPrompt = a.intent === 'CHECKOUT' ? 'Do you want me to proceed to checkout with this product?' : a.intent === 'REMOVE_FROM_CART' ? 'Remove this product from your cart?' : 'Please confirm.';
        result.message = result.confirmationPrompt;
      } else {
        result.message = 'Working on it…';
      }
      break;
    }
    case 'COMPARE_PRODUCTS': {
      const list = context.compareIds?.length >= 2 ? context.compareIds : (context.visibleProductIds || []);
      let ids = (a.products || []).map((p) => resolveProduct(p, context)).filter(Boolean);
      if (ids.length < 2) ids = list.slice(0, 2);
      if (ids.length < 2) { result.success = false; result.message = 'Show me at least two products first.'; break; }
      const r = await executeTool('compareProducts', { productIds: ids.map(String) }, { user });
      if (!r.success) { result.success = false; result.message = r.error; break; }
      const { cheapest, bestRated } = r.comparison.facts;
      result.action = 'COMPARE_PRODUCTS';
      result.data = { comparison: r.comparison };
      result.message = a.entities?.focus === 'price' ? `${cheapest.name} is cheaper at ${formatINR(cheapest.price)}.`
        : a.entities?.focus === 'rating' ? (bestRated ? `${bestRated.name} has the better rating, ${bestRated.rating} stars.` : 'Neither product has ratings yet.')
          : `Comparing ${r.comparison.products.length} products. ${cheapest.name} is the cheapest${bestRated ? ` and ${bestRated.name} is rated highest` : ''}.`;
      break;
    }
    default: {
      // Orders, knowledge, help, support -> answered by the shopping assistant with the same tools.
      if (['GET_ORDER_STATUS', 'RETURN_ELIGIBILITY', 'HUMAN_SUPPORT'].includes(a.intent) && !user && a.intent !== 'RETURN_ELIGIBILITY') {
        result.success = false; result.requiresAuth = true; result.navigation = buildNavigation('login');
        result.message = 'Please sign in so I can look up your orders.';
        break;
      }
      const out = { content: '', products: [], comparison: null, actions: [], quickReplies: [], sources: [], toolCalls: [] };
      await shoppingAgent.runRuleBased(a, { user, guestId: context.guestId, focusedProductId: context.focusedProductId, visibleProductIds: context.visibleProductIds || [], filters: current, ragConfig: cfg.rag }, text, out);
      result.action = 'RESPOND';
      result.message = out.content;
      result.data = { products: out.products, sources: out.sources };
      const nav = out.actions.find((x) => x.type === 'NAVIGATE');
      if (nav) result.navigation = nav.navigation;
      if (a.intent === 'UNKNOWN') result.success = false;
    }
  }

  await VoiceCommandLog.create({
    user: user?.id, sessionId, platform, transcript: text, normalized: text.toLowerCase(), intent: a.intent, engine, action: { action: result.action, filters: result.data?.filters, navigation: result.navigation?.target },
    valid: true, executed: !result.requiresConfirmation && result.success, resultCount: result.data?.resultCount, latencyMs: Date.now() - started,
  }).catch(() => {});
  AnalyticsEvent.create({ event: 'voice_command_executed', user: user?.id, sessionId, platform, properties: { intent: a.intent, engine } }).catch(() => {});
  return result;
}

/**
 * Executes a cart/wishlist/checkout action that came back from /interpret. The action is
 * re-validated here (never trusted from the client), and sensitive actions require confirmed=true.
 */
async function execute({ action, payload = {}, confirmed = false, user, guestId }) {
  const allowed = ['ADD_TO_CART', 'REMOVE_FROM_CART', 'UPDATE_CART_QUANTITY', 'ADD_TO_WISHLIST', 'CHECKOUT'];
  if (!allowed.includes(action)) throw ApiError.badRequest('Action is not executable');
  if (RISK[action] === 'sensitive' && !confirmed) throw ApiError.badRequest('This action requires explicit confirmation');
  const ctx = { user, guestId, focusedProductId: payload.productId, visibleProductIds: [] };
  const pid = payload.productId && /^[a-f0-9]{24}$/.test(payload.productId) ? payload.productId : undefined;
  let r;
  switch (action) {
    case 'ADD_TO_CART': r = await executeTool('addToCart', { productId: pid, quantity: payload.quantity || 1, size: payload.variant?.size, color: payload.variant?.color, variantSku: payload.variant?.sku }, ctx); break;
    case 'REMOVE_FROM_CART': r = await executeTool('removeFromCart', { productId: pid, confirmed: true }, ctx); break;
    case 'UPDATE_CART_QUANTITY': r = await executeTool('updateCartQuantity', { productId: pid, quantity: payload.quantity }, ctx); break;
    case 'ADD_TO_WISHLIST': r = await executeTool('addToWishlist', { productId: pid }, ctx); break;
    case 'CHECKOUT': {
      if (pid) {
        r = await executeTool('addToCart', { productId: pid, quantity: 1, size: payload.variant?.size, color: payload.variant?.color }, ctx);
        if (!r.success && !/at most|available/.test(r.error || '')) return { ...r, message: r.error };
      }
      return { success: true, action: 'NAVIGATE', navigation: buildNavigation('checkout'), message: 'Opening checkout. Nothing is ordered until you confirm and pay.' };
    }
    default: break;
  }
  return { ...r, message: r.success ? r.message : r.error };
}

/** Server-side speech-to-text (OpenAI-compatible /audio/transcriptions, e.g. Groq Whisper). */
async function transcribe(file, { language } = {}) {
  if (env.SPEECH_TO_TEXT_PROVIDER === 'none') throw new ApiError(501, 'Server speech-to-text is not configured. Use on-device recognition or type your command.', undefined, 'STT_NOT_CONFIGURED');
  if (!file) throw ApiError.badRequest('Audio file is required');
  const base = (env.SPEECH_TO_TEXT_BASE_URL || (env.SPEECH_TO_TEXT_PROVIDER === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1')).replace(/\/$/, '');
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype }), file.originalname || 'audio.webm');
  form.append('model', env.SPEECH_TO_TEXT_MODEL);
  if (language) form.append('language', language);
  const res = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${env.SPEECH_TO_TEXT_API_KEY}` }, body: form, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw ApiError.unavailable(`Transcription failed (${res.status})`);
  const data = await res.json();
  return { transcript: String(data.text || '').trim().slice(0, 500) };
}

function capabilities() {
  return { serverTranscription: env.SPEECH_TO_TEXT_PROVIDER !== 'none', provider: env.SPEECH_TO_TEXT_PROVIDER, intents: INTENTS, targets: Object.keys(TARGETS), tools: Object.keys(tools) };
}

module.exports = { interpret, execute, transcribe, capabilities };
