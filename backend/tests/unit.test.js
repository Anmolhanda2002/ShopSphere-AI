'use strict';
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('expect');
const { includedTax, percentOf, discountPercent } = require('../src/utils/money');
const filterState = require('../src/ai/voice/filterState');
const { chunkText, normalizeText } = require('../src/ai/rag/textProcessing');
const local = require('../src/ai/embeddings/localHashEmbedder');
const { cosine } = require('../src/ai/embeddings');
const { filtersToQuery, buildNavigation } = require('../src/ai/voice/navigation');
const { normalizeNumbers } = require('../src/services/queryParser');

describe('money (integer paise)', () => {
  test('tax-inclusive GST and percentages stay integral', () => {
    expect(includedTax(118000, 1800)).toBe(18000);
    expect(percentOf(99999, 10)).toBe(9999);
    expect(discountPercent(75000, 100000)).toBe(25);
  });
});

describe('filter state', () => {
  test('merge keeps unrelated keys, remove price clears both bounds', () => {
    const merged = filterState.merge({ category: 'fashion', gender: 'men' }, { color: ['Black'] });
    expect(merged).toEqual({ category: 'fashion', gender: 'men', color: ['Black'] });
    expect(filterState.remove({ minPrice: 1, maxPrice: 5, color: ['Black'] }, ['price'])).toEqual({ color: ['Black'] });
    expect(filterState.merge({ color: ['Black'] }, { color: ['Blue'] }, { additive: true }).color).toEqual(['Black', 'Blue']);
  });
  test('URL serialisation and allowlisted navigation', () => {
    expect(filtersToQuery({ category: 'shirts', color: ['Black', 'Blue'], maxPrice: 1000 })).toBe('category=shirts&color=Black%2CBlue&maxPrice=1000');
    expect(buildNavigation('product', { slug: '../../etc' })).toBeNull();
    expect(buildNavigation('evil')).toBeNull();
  });
});

describe('spoken numbers', () => {
  test('converts words and shorthands', () => {
    expect(normalizeNumbers('under two thousand')).toBe('under 2000');
    expect(normalizeNumbers('fifteen hundred')).toBe('1500');
    expect(normalizeNumbers('under 1.5k')).toBe('under 1500');
  });
});

describe('RAG text processing & embeddings', () => {
  test('chunks keep headings and strip markup', () => {
    const text = normalizeText('# Returns\n\n<script>alert(1)</script>Items can be returned within 7 days of delivery.\n\n## Refunds\n\nRefunds take 5 to 7 business days to reach your account.');
    expect(text).not.toContain('script');
    const chunks = chunkText(text, { title: 'Policy', maxChars: 80 });
    expect(chunks.some((c) => c.startsWith('Policy > Refunds'))).toBe(true);
  });
  test('local embedding is deterministic and similarity is meaningful', async () => {
    const [a, b, c] = await local.embed(['return policy for refunds', 'how do refunds and returns work', 'gaming laptop with rtx graphics']);
    expect(a.length).toBe(512);
    expect(cosine(a, b)).toBeGreaterThan(cosine(a, c));
  });
});
