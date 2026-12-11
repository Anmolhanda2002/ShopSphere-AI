'use strict';
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const { slugify } = require('../utils/text');

/**
 * Vocabulary built from the live category & brand collections. Used by the search query parser,
 * the voice intent engine and the AI tools so that entity resolution always reflects the actual
 * database (never a hardcoded frontend list).
 */
let cached = null;
let cachedAt = 0;
const TTL = 60 * 1000;

const COLORS = ['black', 'white', 'blue', 'navy', 'red', 'green', 'olive', 'grey', 'gray', 'beige', 'brown', 'pink', 'purple', 'yellow', 'orange', 'maroon', 'silver', 'gold', 'rose gold', 'teal', 'cream', 'khaki', 'multicolor', 'charcoal', 'lavender', 'mustard', 'peach', 'wine', 'sky blue', 'tan'];
const COLOR_CANON = { gray: 'Grey', 'navy blue': 'Navy', 'multi color': 'Multicolor', 'multicolour': 'Multicolor', 'golden': 'Gold' };
const MATERIALS = ['cotton', 'polyester', 'linen', 'denim', 'leather', 'faux leather', 'wool', 'silk', 'rayon', 'nylon', 'suede', 'canvas', 'mesh', 'stainless steel', 'steel', 'aluminium', 'wood', 'glass', 'ceramic', 'cast iron', 'plastic', 'fleece', 'chiffon', 'georgette', 'spandex', 'bamboo', 'microfiber', 'velvet', 'brass', 'synthetic', 'knit'];
const GENDER_WORDS = {
  men: 'men', mens: 'men', "men's": 'men', man: 'men', male: 'men', gents: 'men', boys: 'kids', boy: 'kids',
  women: 'women', womens: 'women', "women's": 'women', woman: 'women', ladies: 'women', female: 'women', girls: 'kids', girl: 'kids',
  kids: 'kids', "kids'": 'kids', kid: 'kids', children: 'kids', child: 'kids', baby: 'kids', unisex: 'unisex',
};

/** Synonyms that map common phrases to category slugs. Category documents can add more via `synonyms`. */
const CATEGORY_SYNONYMS = {
  clothes: 'fashion', clothing: 'fashion', apparel: 'fashion', garments: 'fashion', outfits: 'fashion',
  shoes: 'footwear', shoe: 'footwear', 'foot wear': 'footwear',
  mobile: 'smartphones', mobiles: 'smartphones', 'mobile phones': 'smartphones', 'mobile phone': 'smartphones', phone: 'smartphones', phones: 'smartphones', cellphone: 'smartphones', smartphone: 'smartphones',
  laptop: 'laptops', notebook: 'laptops', 'notebook computer': 'laptops',
  tablet: 'tablets', ipad: 'tablets',
  headphone: 'headphones', headset: 'headphones',
  earphones: 'earbuds', earphone: 'earbuds', earbud: 'earbuds', tws: 'earbuds',
  'smart watch': 'smartwatches', smartwatch: 'smartwatches', 'fitness band': 'smartwatches',
  speaker: 'speakers', 'bluetooth speaker': 'speakers', camera: 'cameras', dslr: 'cameras',
  tshirt: 't-shirts', tshirts: 't-shirts', 't shirt': 't-shirts', 't shirts': 't-shirts', 't-shirt': 't-shirts', tee: 't-shirts', tees: 't-shirts',
  shirt: 'shirts', jean: 'jeans', denims: 'jeans', trouser: 'trousers', pants: 'trousers', chinos: 'trousers',
  dress: 'dresses', gown: 'dresses', saree: 'sarees', sari: 'sarees', kurta: 'kurtas', kurti: 'kurtas', kurtis: 'kurtas',
  jacket: 'jackets', hoodie: 'hoodies', sweatshirt: 'sweatshirts', 'ethnic': 'ethnic-wear',
  sneaker: 'sneakers', trainers: 'sneakers', 'running shoe': 'running-shoes', 'running shoes': 'running-shoes', 'running': 'running-shoes',
  'formal shoe': 'formal-shoes', 'formal shoes': 'formal-shoes', 'casual shoe': 'casual-shoes', 'casual shoes': 'casual-shoes',
  sandal: 'sandals', heel: 'heels', boot: 'boots', slipper: 'slippers', flipflops: 'slippers', 'flip flops': 'slippers',
  watch: 'watches', bag: 'bags', backpack: 'bags', handbag: 'bags', wallet: 'wallets', sunglass: 'sunglasses', shades: 'sunglasses', belt: 'belts',
  jewelry: 'jewellery', jewelery: 'jewellery', necklace: 'jewellery', earrings: 'jewellery',
  decor: 'home-decor', 'home decor': 'home-decor', lamp: 'lighting', lights: 'lighting', sofa: 'furniture', chair: 'furniture', table: 'furniture',
  cookware: 'cookware', pan: 'cookware', pans: 'cookware', bedsheet: 'bedding', bedsheets: 'bedding', pillow: 'bedding',
  skincare: 'skincare', 'skin care': 'skincare', moisturizer: 'skincare', serum: 'skincare', shampoo: 'haircare', 'hair care': 'haircare',
  lipstick: 'makeup', 'make up': 'makeup', perfume: 'fragrances', perfumes: 'fragrances', deodorant: 'fragrances', trimmer: 'grooming', razor: 'grooming',
  dumbbell: 'fitness-equipment', dumbbells: 'fitness-equipment', 'gym equipment': 'fitness-equipment', 'yoga mat': 'yoga', bicycle: 'cycling', cycle: 'cycling',
  novel: 'fiction', novels: 'fiction', 'story books': 'fiction', pen: 'office-supplies', pens: 'office-supplies', notebooks: 'notebooks', diary: 'notebooks',
  paint: 'art-supplies', paints: 'art-supplies', 'board game': 'board-games', puzzle: 'puzzles', toys: 'toys-and-games', toy: 'toys-and-games', games: 'toys-and-games',
  electronic: 'electronics', gadgets: 'electronics', gadget: 'electronics', beauty: 'beauty-and-personal-care', cosmetics: 'beauty-and-personal-care',
  kitchen: 'home-and-kitchen', home: 'home-and-kitchen', sports: 'sports-and-fitness', fitness: 'sports-and-fitness', gym: 'sports-and-fitness',
  books: 'books-and-stationery', book: 'books-and-stationery', stationery: 'books-and-stationery', accessories: 'accessories',
};

async function load() {
  const [categories, brands] = await Promise.all([
    Category.find({ isActive: true }).select('name slug parent ancestors level synonyms gender filters').lean(),
    Brand.find({ isActive: true }).select('name slug').lean(),
  ]);
  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  const byId = new Map(categories.map((c) => [String(c._id), c]));
  const phraseToCategory = new Map();
  for (const [phrase, slug] of Object.entries(CATEGORY_SYNONYMS)) if (bySlug.has(slug)) phraseToCategory.set(phrase, slug);
  for (const c of categories) {
    const n = c.name.toLowerCase().replace(/&/g, 'and');
    phraseToCategory.set(n, c.slug);
    phraseToCategory.set(n.replace(/'/g, ''), c.slug);
    phraseToCategory.set(c.slug.replace(/-/g, ' '), c.slug);
    for (const s of c.synonyms || []) phraseToCategory.set(s.toLowerCase(), c.slug);
  }
  const brandByPhrase = new Map();
  for (const b of brands) {
    brandByPhrase.set(b.name.toLowerCase(), b.slug);
    brandByPhrase.set(b.slug.replace(/-/g, ' '), b.slug);
  }
  // Words for typo correction: single-word category phrases, brand words, colours, materials.
  const vocabulary = new Set([
    ...[...phraseToCategory.keys()].filter((p) => !p.includes(' ')),
    ...[...brandByPhrase.keys()].filter((p) => !p.includes(' ')),
    ...COLORS.filter((c) => !c.includes(' ')),
    ...MATERIALS.filter((m) => !m.includes(' ')),
    'wireless', 'bluetooth', 'running', 'casual', 'formal', 'cotton', 'leather', 'gaming', 'waterproof',
  ]);
  /** Gender collection categories per root, e.g. fashion -> { men: 'mens-clothing', women: ... } */
  const genderCollections = {};
  for (const c of categories) {
    if (c.gender && c.parent) {
      const root = byId.get(String(c.parent));
      if (root) { genderCollections[root.slug] = genderCollections[root.slug] || {}; genderCollections[root.slug][c.gender] = c.slug; }
    }
  }
  return { categories, bySlug, byId, phraseToCategory, brandByPhrase, brands, vocabulary: [...vocabulary], genderCollections };
}

async function getVocabulary() {
  if (cached && Date.now() - cachedAt < TTL) return cached;
  cached = await load();
  cachedAt = Date.now();
  return cached;
}

function invalidate() { cached = null; }

/** Root slug of a category slug (e.g. 'shirts' -> 'fashion'). */
function rootOf(vocab, slug) {
  const c = vocab.bySlug.get(slug);
  if (!c) return null;
  if (!c.ancestors?.length) return c.slug;
  const root = vocab.byId.get(String(c.ancestors[0]));
  return root ? root.slug : c.slug;
}

const canonicalColor = (c) => COLOR_CANON[c.toLowerCase()] || c.replace(/\b\w/g, (m) => m.toUpperCase());
const canonicalMaterial = (m) => m.replace(/\b\w/g, (x) => x.toUpperCase());

module.exports = { getVocabulary, invalidate, rootOf, canonicalColor, canonicalMaterial, COLORS, MATERIALS, GENDER_WORDS, CATEGORY_SYNONYMS, slugify };
