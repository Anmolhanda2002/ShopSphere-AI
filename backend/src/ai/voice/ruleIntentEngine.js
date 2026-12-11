'use strict';
const { parseShoppingQuery, normalize } = require('../../services/queryParser');
const { COLORS, canonicalColor } = require('../../services/catalogVocabulary');

/**
 * Deterministic intent engine for voice commands and chat messages. It is the primary engine for
 * voice (fast, predictable, testable) and the fallback when no LLM provider is configured. Output
 * is a structured action that is validated against intentSchema before anything executes.
 */

const ORDINALS = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4, sixth: 5, last: -1 };
const QTY_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1, single: 1, couple: 2, pair: 2 };
const OCCASION_WORDS = ['gift', 'gifts', 'present', 'presents', 'birthday', 'anniversary', 'wedding', 'diwali', 'festive', 'occasion', 'suggest', 'suggestion', 'recommend', 'something', 'anything', 'popular', 'good', 'nice', 'best', 'cool', 'for', 'him', 'her', 'dad', 'mom', 'friend', 'wife', 'husband'];

const NAV_PATTERNS = [
  [/\b(home\s?page|homepage|main page|home screen|start page)\b|^(go\s+)?home$|\b(go|take me|navigate)\s+(back\s+)?home\b/, 'home'],
  [/\b(my\s+)?(cart|bag|basket|shopping cart)\b/, 'cart'],
  [/\b(my\s+)?(wish\s?list|favou?rites|saved items)\b/, 'wishlist'],
  [/\b(my\s+)?(profile|account|account settings)\b/, 'profile'],
  [/\b(my\s+)?(addresses|address book)\b/, 'addresses'],
  [/\b(my\s+)?notifications?\b/, 'notifications'],
  [/\bcheck\s?out(\s+page)?\b/, 'checkout'],
  [/\b(support|help\s?cent(er|re)|customer care)\b/, 'support'],
  [/\b(all\s+)?categories\b/, 'categories'],
  [/\b(my\s+)?returns?\b(?!\s+policy)/, 'returns'],
  [/\bsign\s?in|log\s?in\b/, 'login'],
];
const NAV_VERB = /^(please\s+)?(open|go\s+to|goto|take\s+me\s+to|navigate\s+to|show(\s+me)?|view|visit|see|bring\s+up|display|launch)\b/;

function quantityIn(t) {
  const m = /\b(\d{1,2})\b(?!\s*(?:percent|gb|inch|rs|rupees|stars?))/.exec(t);
  if (m) return Math.min(10, Math.max(1, Number(m[1])));
  for (const [w, n] of Object.entries(QTY_WORDS)) if (new RegExp(`\\b${w}\\s+(of\\s+)?(these|this|them|those|it|units?|pieces?|items?|more)\\b`).test(t)) return n;
  return undefined;
}

function productRefIn(t) {
  const m = /\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|last)\b(?:\s+(one|product|item|shoe|shoes|shirt|option|result|phone|laptop))?/.exec(t);
  if (m) return { ref: 'index', index: ORDINALS[m[1]] };
  if (/\b(this|it|that|these|this one|this product|this item)\b/.test(t)) return { ref: 'focused' };
  return null;
}

function compareRefs(t) {
  if (/\bfirst\s+two\b|\btop\s+two\b/.test(t)) return [{ ref: 'index', index: 0 }, { ref: 'index', index: 1 }];
  const ords = [...t.matchAll(/\b(first|second|third|fourth|fifth|last)\b/g)].map((m) => ({ ref: 'index', index: ORDINALS[m[1]] }));
  if (ords.length >= 2) return ords.slice(0, 4);
  return null; // "these two" -> resolved from context (compare list / visible products)
}

/**
 * @param {string} text  transcript or chat message
 * @param {object} ctx   { route, filters, focusedProductId, visibleProductIds, cartItems, onListing }
 * @param {object} vocab live catalog vocabulary
 */
function detect(text, ctx = {}, vocab) {
  const raw = String(text || '').trim();
  const t = normalize(raw);
  const base = { entities: {}, requiresConfirmation: false, confidence: 0.9 };
  if (!t) return { ...base, intent: 'UNKNOWN', confidence: 0 };

  // ---- confirmations ----
  if (/^(yes|yeah|yep|yup|sure|confirm|confirmed|ok|okay|go ahead|do it|proceed|please do|haan|ha)\b/.test(t) && t.split(' ').length <= 5) return { ...base, intent: 'CONFIRM' };
  if (/^(no|nope|cancel|stop|never ?mind|don'?t|dont|nahi)\b/.test(t) && t.split(' ').length <= 5) return { ...base, intent: 'CANCEL' };

  // ---- greeting / help ----
  if (/^(hi|hello|hey|hii+|namaste|good (morning|afternoon|evening))\b/.test(t) && t.split(' ').length <= 4) return { ...base, intent: 'GREETING' };
  if (/\b(what can you do|how (do|can) (i|you) use|^help$|help me (find|shop|choose|pick)( a| some)?( product| something| products)?$)/.test(t)) return { ...base, intent: 'HELP' };

  // ---- human support ----
  if (/\b(talk|speak|chat|connect)\b.*\b(human|agent|person|someone|representative|executive|support|customer care)\b|\bhuman support\b|\breal person\b|\braise a complaint\b|\bfile a complaint\b/.test(t)) {
    return { ...base, intent: 'HUMAN_SUPPORT', question: raw.slice(0, 500) };
  }

  // ---- orders ----
  const orderNo = /\b(ss\d{6}[a-z0-9]{6})\b/i.exec(raw);
  if (orderNo || /\b(where('s| is)|track|tracking|status of|status for)\b.*\b(order|package|parcel|delivery|shipment)\b|\border status\b|\bwhen will (my|the) (order|package) (arrive|come)\b/.test(t)) {
    return { ...base, intent: 'GET_ORDER_STATUS', orderNumber: orderNo ? orderNo[1].toUpperCase() : undefined };
  }
  if (/\b(my|recent|past|previous|all)\s+orders\b|\border history\b|\bshow\s+(me\s+)?(my\s+)?orders\b/.test(t)) {
    return { ...base, intent: 'LIST_ORDERS', navigation: { target: 'orders' } };
  }
  if (/\b(can i|how (do|can) i|how to|is (this|it)|want to)\s+(return|exchange)\b|\breturn(able)?\s+(this|it)\b|\bis\s+(this|it)\s+returnable\b/.test(t)) {
    return { ...base, intent: 'RETURN_ELIGIBILITY', product: productRefIn(t) || undefined, question: raw.slice(0, 500) };
  }

  // ---- cart / wishlist ----
  if (/\b(remove|delete|take out|drop)\b.*\b(from|out of)\s+(my\s+|the\s+)?(cart|bag|basket)\b|\bremove\s+(this|it)\s+from\b/.test(t)) {
    return { ...base, intent: 'REMOVE_FROM_CART', product: productRefIn(t) || { ref: 'focused' }, requiresConfirmation: true };
  }
  if (/\b(add|save|put|move|keep)\b.*\b(wish\s?list|favou?rites?|saved)\b|\bwishlist\s+(this|it)\b|\bsave (this|it) for later\b/.test(t)) {
    return { ...base, intent: 'ADD_TO_WISHLIST', product: productRefIn(t) || { ref: 'focused' } };
  }
  const qtyUpdate = /\b(increase|decrease|reduce|change|set|update|make)\b.*\bquantity\b.*?\b(?:to\s+)?(\d{1,2})\b|\bquantity\s+(?:to\s+)?(\d{1,2})\b/.exec(t);
  if (qtyUpdate) return { ...base, intent: 'UPDATE_CART_QUANTITY', quantity: Math.min(10, Number(qtyUpdate[2] || qtyUpdate[3])), product: productRefIn(t) || { ref: 'focused' } };
  if (/\b(what('s| is)|show)\s+(in\s+)?(my\s+)?(cart|bag)\b.*\b(total|items?|in it)?\b/.test(t) && /\bwhat\b/.test(t)) return { ...base, intent: 'GET_CART' };
  if (/\b(buy|purchase|order)\s+(this|it|now|these)\b|\bplace\s+(the\s+|my\s+|an\s+)?order\b|\bproceed\s+to\s+(checkout|payment)\b|\bpay\s+now\b|\bbuy\s+now\b/.test(t)) {
    return { ...base, intent: 'CHECKOUT', product: productRefIn(t) || undefined, requiresConfirmation: true };
  }
  if (/\b(add|put|throw|get)\b.*\b(cart|bag|basket)\b|^(please\s+)?add\s+(\d+|one|two|three|four|five|a|an)?\s*(of\s+)?(this|these|it|them|that|the\s+\w+(\s+one)?)\b|^add\s+(this|it)\b/.test(t)) {
    const parsed = parseShoppingQuery(raw, vocab);
    return {
      ...base,
      intent: 'ADD_TO_CART',
      product: productRefIn(t) || { ref: 'focused' },
      quantity: quantityIn(t.replace(/\b(size|uk)\s+\d+\b/g, '')) || 1,
      variant: { size: parsed.filters.sizes?.[0], color: parsed.filters.colors?.[0] },
    };
  }

  // ---- knowledge questions ("difference between cotton and polyester", policies) ----
  const policyWords = /\b(return|refund|exchange|shipping|delivery|deliver|cod|cash on delivery|warranty|guarantee|payment|pay|emi|upi|cancel(lation)?|policy|privacy|terms|size guide|size chart|track|coupon|discount code|gst|invoice|contact|customer care)\b/;
  const diffMaterials = /\b(difference|differences|compare)\b.*\bbetween\b\s+([a-z]+)\s+(and|vs|versus)\s+([a-z]+)/.exec(t);
  if (diffMaterials && !/\b(first|second|third|these|this|those|two)\b/.test(t)) return { ...base, intent: 'KNOWLEDGE_QUESTION', question: raw.slice(0, 500) };
  if (/^(what|how|when|why|do you|does|can i|can you|is there|are there|is it|will|should i|which payment)\b/.test(t) && policyWords.test(t)) {
    return { ...base, intent: 'KNOWLEDGE_QUESTION', question: raw.slice(0, 500) };
  }

  // ---- compare / similar / details ----
  if (/\bcompare\b|\bwhich\s+(one\s+)?(is|has|of these|of them)\b.*\b(cheaper|cheapest|better|best|more expensive|costlier|higher rated|rating|lighter|bigger)\b|\b(show|what are)\s+(me\s+)?the\s+differences?\b|\bdifferences?\s+between\s+(the|these|them|those)\b|\bversus\b|\bvs\b/.test(t)) {
    let focus = 'overall';
    if (/cheap|price|cost|expensive|afford/.test(t)) focus = 'price';
    else if (/rating|rated|review|better/.test(t)) focus = 'rating';
    return { ...base, intent: 'COMPARE_PRODUCTS', products: compareRefs(t) || undefined, entities: { focus } };
  }
  if (/\b(similar|alternatives?|like (this|it|that)|related products|more like)\b/.test(t)) return { ...base, intent: 'SHOW_SIMILAR', product: productRefIn(t) || { ref: 'focused' } };
  if (/\b(tell me (more )?about|details (of|for|about)|specs|specifications|describe|more info(rmation)?( about| on)?)\b/.test(t) && productRefIn(t)) {
    return { ...base, intent: 'PRODUCT_DETAILS', product: productRefIn(t) };
  }
  const openNth = /^(please\s+)?(open|show|view)\s+(me\s+)?(the\s+)?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)\s+(one|product|item|result|option)\b/.exec(t);
  if (openNth) return { ...base, intent: 'PRODUCT_DETAILS', product: { ref: 'index', index: ORDINALS[openNth[5]] }, entities: { open: true } };

  // ---- filter removal / clearing (before general parsing) ----
  const removeKeys = new Set();
  for (const m of t.matchAll(/\b(?:remove|clear|delete|reset|drop|undo|cancel|without|no more|get rid of)\s+(?:the\s+|my\s+|all\s+)?(?:(?:minimum|maximum|max|min|lowest|highest)\s+)?(colou?rs?|price|budget|brands?|sizes?|ratings?|discounts?|gender|materials?|categor(?:y|ies)|stock|availability|sort(?:ing)?|search(?:\s+term)?|query)\b/g)) {
    const k = m[1];
    if (/colou?r/.test(k)) removeKeys.add('color');
    else if (/price|budget/.test(k)) removeKeys.add(/\b(minimum|min|lowest)\b/.test(m[0]) ? 'minPrice' : /\b(maximum|max|highest)\b/.test(m[0]) ? 'maxPrice' : 'price');
    else if (/brand/.test(k)) removeKeys.add('brand');
    else if (/size/.test(k)) removeKeys.add('size');
    else if (/rating/.test(k)) removeKeys.add('minRating');
    else if (/discount/.test(k)) removeKeys.add('minDiscount');
    else if (/gender/.test(k)) removeKeys.add('gender');
    else if (/material/.test(k)) removeKeys.add('material');
    else if (/categor/.test(k)) { removeKeys.add('category'); removeKeys.add('subcategory'); }
    else if (/stock|availability/.test(k)) removeKeys.add('inStock');
    else if (/sort/.test(k)) removeKeys.add('sort');
    else if (/search|query/.test(k)) removeKeys.add('q');
  }
  if (removeKeys.size) return { ...base, intent: 'REMOVE_FILTERS', removeFilters: [...removeKeys] };
  if (/\b(remove|clear|reset|delete)\s+(all\s+)?(the\s+|my\s+)?filters?\b|\bclear\s+all\b|\bstart\s+over\b|\bshow\s+(me\s+)?everything\b|\bno\s+filters?\b/.test(t)) {
    return { ...base, intent: 'CLEAR_FILTERS' };
  }
  const removeValue = /\b(?:remove|exclude|without|drop|hide)\s+(?:the\s+)?([a-z][a-z ]{1,30}?)\s*(?:colou?r|brand|size|products?|items?)?$/.exec(t);
  if (removeValue) {
    const word = removeValue[1].trim();
    if (COLORS.includes(word)) return { ...base, intent: 'REMOVE_FILTERS', removeValues: [{ key: 'color', value: canonicalColor(word) }] };
    const brandSlug = vocab.brandByPhrase.get(word);
    if (brandSlug) return { ...base, intent: 'REMOVE_FILTERS', removeValues: [{ key: 'brand', value: brandSlug }] };
  }

  // ---- pure navigation (no product terms) ----
  // "home page" must not be read as the Home & Kitchen category.
  if (NAV_PATTERNS[0][0].test(t) && (NAV_VERB.test(t) || t.split(' ').length <= 4)) {
    return { ...base, intent: 'NAVIGATE', navigation: { target: 'home' } };
  }
  const parsed = parseShoppingQuery(raw, vocab);
  const pf = parsed.filters;
  const hasProductFilters = Boolean(pf.category || pf.subcategory || pf.brands || pf.colors || pf.sizes || pf.material || pf.gender || pf.minPrice !== undefined || pf.maxPrice !== undefined || pf.minRating !== undefined || pf.minDiscount !== undefined || pf.inStock || pf.attrs);
  if (!hasProductFilters) {
    for (const [re, target] of NAV_PATTERNS) {
      if (re.test(t) && (NAV_VERB.test(t) || t.split(' ').length <= 4)) {
        return { ...base, intent: target === 'checkout' ? 'NAVIGATE' : 'NAVIGATE', navigation: { target } };
      }
    }
  }

  // ---- search / filters / sort ----
  const occasion = parsed.textTerms.some((w) => ['gift', 'gifts', 'present', 'birthday', 'anniversary', 'wedding', 'diwali'].includes(w));
  const textTerms = parsed.textTerms.filter((w) => !OCCASION_WORDS.includes(w) && !['products', 'product', 'items', 'stuff', 'things', 'filter', 'only', 'color', 'colour', 'clothes'].includes(w));
  const isPopular = /\b(popular|trending|best ?sellers?|top products)\b/.test(t);
  let sort = parsed.sort;
  if (!sort && (occasion || isPopular)) sort = 'popularity';

  const patch = {};
  if (pf.category) patch.category = pf.category;
  if (pf.subcategory) patch.subcategory = pf.subcategory;
  if (pf.brands) patch.brand = pf.brands;
  if (pf.colors) patch.color = pf.colors;
  if (pf.sizes) patch.size = pf.sizes;
  if (pf.material) patch.material = [pf.material];
  if (pf.gender) patch.gender = pf.gender;
  for (const k of ['minPrice', 'maxPrice', 'minRating', 'minDiscount']) if (pf[k] !== undefined) patch[k] = pf[k];
  if (pf.inStock) patch.inStock = true;
  if (pf.attrs) patch.attrs = Object.fromEntries(Object.entries(pf.attrs).map(([k, v]) => [k, [v]]));
  if (textTerms.length) patch.q = textTerms.join(' ');

  const hasPatch = Object.keys(patch).length > 0;
  if (!hasPatch && sort) {
    return ctx.onListing ? { ...base, intent: 'SORT_PRODUCTS', filterPatch: { sort } } : { ...base, intent: 'SEARCH_PRODUCTS', filterPatch: { sort }, navigation: { target: 'product-listing' } };
  }
  if (!hasPatch && (occasion || isPopular)) return { ...base, intent: 'SEARCH_PRODUCTS', filterPatch: { sort: 'popularity' }, navigation: { target: 'product-listing' }, entities: { occasion } };
  if (hasPatch) {
    if (sort) patch.sort = sort;
    const current = ctx.filters || {};
    const refinementCue = /\b(only|just|also|and|add|with|filter|now|but|make it|change|instead|in|under|below|above|between|over)\b/.test(t);
    const changesCategory = patch.category && patch.category !== current.category && patch.category !== current.subcategory;
    const startsSearch = /^(please\s+)?(show|find|search|look|get|open|i want|i need|looking|browse|display|give)\b/.test(t);
    const isRefinement = ctx.onListing && Object.keys(current).length > 0 && (!changesCategory || (refinementCue && !startsSearch)) && !patch.q;
    const additive = /\b(also|as well|include|plus|add)\b/.test(t);
    return {
      ...base,
      intent: isRefinement ? 'APPLY_FILTERS' : 'SEARCH_PRODUCTS',
      filterPatch: patch,
      entities: { additive, occasion, corrections: parsed.corrections },
      navigation: { target: 'product-listing' },
      confidence: textTerms.length && !pf.category && !pf.brands ? 0.6 : 0.9,
    };
  }

  // A question we could not map to commerce actions -> knowledge base / LLM.
  if (/\?$/.test(raw) || /^(what|how|when|why|who|where|do|does|can|is|are|should|will)\b/.test(t)) return { ...base, intent: 'KNOWLEDGE_QUESTION', question: raw.slice(0, 500), confidence: 0.5 };
  return { ...base, intent: 'UNKNOWN', confidence: 0.2 };
}

module.exports = { detect, productRefIn, quantityIn };
