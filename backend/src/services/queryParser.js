'use strict';
const { closestWord } = require('../utils/text');
const { COLORS, MATERIALS, GENDER_WORDS, rootOf, canonicalColor, canonicalMaterial } = require('./catalogVocabulary');

/**
 * Deterministic natural-language shopping query parser shared by product search, the voice intent
 * engine and the AI assistant tools. Turns text like "men's black cotton shirts under 1000" into
 * structured filters that are then validated and executed against the database.
 */

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const STOPWORDS = new Set(('show me find search for the a an some any with and of in i want need looking look buy get please products product items item '
  + 'only all good nice rupees rupee rs inr price priced color colour size sized display give list open see view browse let us lets can you could '
  + 'my to that this these those which are is be on by from at it its also just filter filters sort sorted category categories type something '
  + 'shop shopping store new range options option pair pairs set wear').split(' '));

/** Convert spoken numbers ("two thousand", "fifteen hundred", "1.5k", "1,000") to digits. */
function normalizeNumbers(text) {
  let t = text.replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  t = t.replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_, n) => String(Math.round(parseFloat(n) * 1000)));
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:lakh|lac)s?\b/g, (_, n) => String(Math.round(parseFloat(n) * 100000)));
  // word numbers: (tens|units)+ (hundred|thousand)?
  const wordRe = /\b((?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s+(hundred|thousand))?(?:\s+(?:and\s+)?((?:one|two|three|four|five|six|seven|eight|nine)\s+hundred))?\b/g;
  t = t.replace(wordRe, (m, base, mult, extraHundreds) => {
    const parts = base.split(/[\s-]/);
    let n = parts.reduce((s, p) => s + (NUMBER_WORDS[p] || 0), 0);
    if (mult === 'hundred') n *= 100;
    if (mult === 'thousand') n *= 1000;
    if (extraHundreds) n += NUMBER_WORDS[extraHundreds.split(' ')[0]] * 100;
    return String(n);
  });
  t = t.replace(/(\d+)\s+thousand\b/g, (_, n) => String(Number(n) * 1000)).replace(/(\d+)\s+hundred\b/g, (_, n) => String(Number(n) * 100));
  return t;
}

function normalize(text) {
  let t = String(text || '').toLowerCase().normalize('NFKC');
  t = t.replace(/[’`]/g, "'").replace(/₹\s*/g, ' rs ').replace(/\brs\.?\s*/g, ' rs ');
  t = t.replace(/(\d)\s*%/g, '$1 percent ');
  t = t.replace(/(\d),(?=\d{2,3}\b)/g, '$1'); // thousands separators: 2,000 → 2000
  t = t.replace(/[^\p{L}\p{N}\s'.+-]/gu, ' ');
  t = normalizeNumbers(t);
  t = t.replace(/\bt\s+shirts?\b/g, 't-shirts').replace(/\btshirts?\b/g, 't-shirts');
  return t.replace(/\s+/g, ' ').trim();
}

const NUM = '(\\d+(?:\\.\\d+)?)';
const CUR = '(?:\\s*(?:rs|rupees?|inr))?';

/**
 * Parse a shopping query.
 * @returns {{ filters: object, sort?: string, textTerms: string[], corrections: object[], matched: string[] }}
 */
function parseShoppingQuery(input, vocab, { context } = {}) {
  let t = ` ${normalize(input)} `;
  const filters = {};
  const matched = [];
  const corrections = [];
  let sort;
  const take = (re, fn) => {
    t = t.replace(re, (...args) => { fn(...args); matched.push(args[0].trim()); return ' '; });
  };

  // ---- sort phrases ----
  const sorts = [
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:lowest|low|cheapest|least)\s+(?:price|cost)(?:\s+first)?\b|\bprice\s+low\s+to\s+high\b|\blow\s+to\s+high\b|\bcheapest(?:\s+first)?\b/g, 'price_asc'],
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:highest|high|most\s+expensive)\s+(?:price|cost)(?:\s+first)?\b|\bprice\s+high\s+to\s+low\b|\bhigh\s+to\s+low\b|\bmost\s+expensive\b|\bcostliest\b/g, 'price_desc'],
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:top|best|highest)[\s-]rated\b|\bsort(?:ed)?\s+by\s+rating\b|\bby\s+rating\b/g, 'rating'],
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:newest|latest)(?:\s+(?:first|arrivals|products))?\b|\bnew\s+arrivals\b|\bsort(?:ed)?\s+by\s+(?:new|date)\b/g, 'newest'],
    [/\b(?:sort(?:ed)?\s+by\s+)?best[\s-]?sell(?:ing|ers?)\b|\bmost\s+sold\b/g, 'bestselling'],
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:most\s+)?popular(?:ity)?\b|\btrending\b/g, 'popularity'],
    [/\b(?:sort(?:ed)?\s+by\s+)?(?:biggest|highest|best|max(?:imum)?)\s+discount(?:s)?\b|\bsort(?:ed)?\s+by\s+discount\b/g, 'discount'],
  ];
  for (const [re, s] of sorts) take(re, () => { sort = s; });

  // ---- rating ----
  take(new RegExp(`\\b(?:rating|rated|ratings)\\s+(?:of\\s+)?(?:above|over|more than|greater than|at least|atleast|minimum|min|\\+)?\\s*${NUM}(?:\\s*(?:stars?|\\+))?(?:\\s+(?:and|&)\\s+(?:above|up|more))?`, 'g'), (_, n) => { filters.minRating = Math.min(5, parseFloat(n)); });
  take(new RegExp(`\\b${NUM}\\s*(?:\\+\\s*)?(?:stars?|star rated)(?:\\s+(?:and|&)\\s+(?:above|up|more))?(?:\\s+(?:rating|rated))?`, 'g'), (_, n) => { filters.minRating = Math.min(5, parseFloat(n)); });
  take(new RegExp(`\\b(?:above|over|at least|minimum)\\s+${NUM}\\s+(?:rating|stars?)\\b`, 'g'), (_, n) => { filters.minRating = Math.min(5, parseFloat(n)); });

  // ---- discount ----
  take(new RegExp(`\\b(?:at\\s+least|atleast|minimum|min|above|over|more than)?\\s*${NUM}\\s*percent\\s*(?:or\\s+more\\s+)?(?:off|discount)(?:\\s+or\\s+more)?`, 'g'), (_, n) => { filters.minDiscount = Math.min(90, parseFloat(n)); });
  take(new RegExp(`\\bdiscount\\s+(?:of\\s+)?(?:above|over|more than|at least|atleast|minimum)?\\s*${NUM}\\s*(?:percent)?`, 'g'), (_, n) => { filters.minDiscount = Math.min(90, parseFloat(n)); });
  take(/\b(?:on\s+sale|discounted|with\s+discount|on\s+offer|offers?)\b/g, () => { if (!filters.minDiscount) filters.minDiscount = 10; });

  // ---- electronics specs ----
  take(/\b(\d{1,3})\s*gb\s*(?:of\s+)?ram\b|\bram\s+(?:of\s+)?(\d{1,3})\s*gb\b/g, (_, a, b) => { filters.attrs = { ...(filters.attrs || {}), ram: `${a || b}GB` }; });
  take(/\b(\d{2,4})\s*gb\s*(?:storage|rom|ssd|internal|memory)\b|\b(\d)\s*tb\b(?:\s*(?:storage|ssd|hdd))?/g, (_, gb, tb) => { filters.attrs = { ...(filters.attrs || {}), storage: gb ? `${gb}GB` : `${tb}TB` }; });
  take(/\b(\d{1,2}(?:\.\d)?)\s*(?:inch|inches|")\b/g, (_, n) => { filters.attrs = { ...(filters.attrs || {}), screenSize: `${n} inch` }; });

  // ---- price ----
  take(new RegExp(`\\b(?:between|from)\\s*(?:rs\\s*)?${NUM}${CUR}\\s*(?:and|to|-)\\s*(?:rs\\s*)?${NUM}${CUR}`, 'g'), (_, a, b) => { filters.minPrice = Math.min(+a, +b); filters.maxPrice = Math.max(+a, +b); });
  take(new RegExp(`\\b(?:rs\\s*)?${NUM}${CUR}\\s*(?:to|-)\\s*(?:rs\\s*)?${NUM}${CUR}\\b(?!\\s*(?:percent|stars?|gb|inch))`, 'g'), (_, a, b) => { filters.minPrice = Math.min(+a, +b); filters.maxPrice = Math.max(+a, +b); });
  take(new RegExp(`\\b(?:under|below|less than|lesser than|within|upto|up to|max(?:imum)?(?:\\s+price)?(?:\\s+(?:of|to|is))?|not more than|cheaper than|budget(?:\\s+of)?|in)\\s*(?:rs\\s*)?${NUM}${CUR}(?!\\s*(?:percent|stars?|gb|inch|tb))`, 'g'), (_, n) => { filters.maxPrice = +n; });
  take(new RegExp(`\\b(?:above|over|more than|greater than|starting(?:\\s+from)?|min(?:imum)?(?:\\s+price)?(?:\\s+(?:of|to|is))?|at least)\\s*(?:rs\\s*)?${NUM}${CUR}(?!\\s*(?:percent|stars?|gb|inch|tb))`, 'g'), (_, n) => { filters.minPrice = +n; });
  take(new RegExp(`\\brs\\s*${NUM}\\b|\\b${NUM}\\s*(?:rs|rupees?|inr)\\b`, 'g'), (_, a, b) => { if (filters.maxPrice === undefined) filters.maxPrice = +(a || b); });

  // ---- availability ----
  take(/\b(?:in[\s-]stock|available(?:\s+now)?|ready\s+to\s+ship)\b/g, () => { filters.inStock = true; });

  // ---- sizes ----
  const SIZE_WORDS = { 'extra small': 'XS', xs: 'XS', small: 'S', s: 'S', medium: 'M', m: 'M', large: 'L', l: 'L', 'extra large': 'XL', xl: 'XL', xxl: 'XXL', 'double xl': 'XXL', '2xl': 'XXL', xxxl: '3XL', '3xl': '3XL' };
  take(/\bsize\s+(extra small|extra large|double xl|xxxl|3xl|2xl|xxl|xl|xs|small|medium|large|s|m|l|\d{1,2})\b|\b(extra small|extra large|xxxl|3xl|2xl|xxl|xl|xs)\b(?:\s+size)?|\b(small|medium|large)\s+size\b/g, (_, a, b, c) => {
    const raw = (a || b || c).toLowerCase();
    const size = SIZE_WORDS[raw] || raw.toUpperCase();
    filters.sizes = [...new Set([...(filters.sizes || []), size])];
  });

  // ---- tokens for gender / colour / material / category / brand ----
  let tokens = t.trim().split(/\s+/).filter(Boolean);
  const consumed = new Array(tokens.length).fill(false);

  // gender
  tokens.forEach((tok, i) => {
    const g = GENDER_WORDS[tok] || GENDER_WORDS[tok.replace(/'s?$/, '')];
    if (g && !consumed[i]) { filters.gender = g; consumed[i] = true; matched.push(tok); }
  });

  const ngramScan = (maxN, lookup, onHit) => {
    for (let n = maxN; n >= 1; n -= 1) {
      for (let i = 0; i + n <= tokens.length; i += 1) {
        if (consumed.slice(i, i + n).some(Boolean)) continue;
        const phrase = tokens.slice(i, i + n).join(' ');
        const hit = lookup(phrase);
        if (hit) { onHit(hit, phrase); for (let k = i; k < i + n; k += 1) consumed[k] = true; matched.push(phrase); }
      }
    }
  };

  const colors = [];
  ngramScan(2, (p) => (COLORS.includes(p) ? p : (p === 'navy blue' ? 'navy' : null)), (c) => colors.push(canonicalColor(c)));
  if (colors.length) filters.colors = [...new Set(colors)];

  ngramScan(2, (p) => (MATERIALS.includes(p) ? p : null), (m) => { filters.material = canonicalMaterial(m); });

  const brandHits = [];
  ngramScan(3, (p) => vocab.brandByPhrase.get(p), (slug) => brandHits.push(slug));

  const catHits = [];
  ngramScan(3, (p) => vocab.phraseToCategory.get(p) || vocab.phraseToCategory.get(p.replace(/s$/, '')), (slug) => catHits.push(slug));

  // ---- typo tolerance on what is left ----
  tokens.forEach((tok, i) => {
    if (consumed[i] || STOPWORDS.has(tok) || /^\d/.test(tok) || tok.length < 4) return;
    const fix = closestWord(tok, vocab.vocabulary);
    if (!fix || fix === tok) return;
    if (vocab.brandByPhrase.has(fix)) { brandHits.push(vocab.brandByPhrase.get(fix)); consumed[i] = true; corrections.push({ from: tok, to: fix }); return; }
    if (vocab.phraseToCategory.has(fix)) { catHits.push(vocab.phraseToCategory.get(fix)); consumed[i] = true; corrections.push({ from: tok, to: fix }); return; }
    if (COLORS.includes(fix)) { filters.colors = [...new Set([...(filters.colors || []), canonicalColor(fix)])]; consumed[i] = true; corrections.push({ from: tok, to: fix }); return; }
    if (MATERIALS.includes(fix)) { filters.material = canonicalMaterial(fix); consumed[i] = true; corrections.push({ from: tok, to: fix }); return; }
    tokens[i] = fix; corrections.push({ from: tok, to: fix });
  });

  if (brandHits.length) filters.brands = [...new Set(brandHits)];

  // ---- category resolution (gender collections: "men's shirts" -> mens-clothing + shirts) ----
  if (catHits.length) {
    const ranked = [...new Set(catHits)].map((slug) => vocab.bySlug.get(slug)).filter(Boolean).sort((a, b) => b.level - a.level);
    const collection = ranked.find((c) => c.gender);
    const typeCat = ranked.find((c) => !c.gender && c.level > 0);
    const root = ranked.find((c) => c.level === 0);
    if (collection) {
      filters.category = collection.slug;
      if (typeCat) filters.subcategory = typeCat.slug;
      if (!filters.gender) filters.gender = collection.gender;
    } else if (typeCat) {
      const rootSlug = rootOf(vocab, typeCat.slug);
      const coll = filters.gender && vocab.genderCollections[rootSlug]?.[filters.gender];
      if (coll) { filters.category = coll; filters.subcategory = typeCat.slug; } else filters.category = typeCat.slug;
    } else if (root) {
      const coll = filters.gender && vocab.genderCollections[root.slug]?.[filters.gender];
      filters.category = coll || root.slug;
    }
  } else if (filters.gender && context?.category) {
    const rootSlug = rootOf(vocab, context.category);
    const coll = vocab.genderCollections[rootSlug]?.[filters.gender];
    if (coll) filters.category = coll;
  }

  const textTerms = tokens.filter((tok, i) => !consumed[i] && !STOPWORDS.has(tok) && !/^\d+(\.\d+)?$/.test(tok) && tok.length > 1 && !GENDER_WORDS[tok]);
  return { filters, sort, textTerms, corrections, matched, normalized: normalize(input) };
}

module.exports = { parseShoppingQuery, normalize, normalizeNumbers, STOPWORDS };
