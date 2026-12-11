'use strict';
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('expect');
const { setup, teardown, api, staffToken, auth } = require('./helpers');

beforeAll(setup);
afterAll(teardown);

const list = (q) => api().get(`/api/v1/products${q}`);

describe('Catalog listing, filters, sorting, pagination', () => {
  test('at least 1,000 products are available', async () => {
    const res = await list('?limit=1');
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBeGreaterThanOrEqual(1000);
  });

  test('pagination pages do not overlap', async () => {
    const [p1, p2] = await Promise.all([list('?limit=24&page=1&sort=newest'), list('?limit=24&page=2&sort=newest')]);
    const ids1 = new Set(p1.body.data.products.map((p) => p._id));
    expect(p2.body.data.products.every((p) => !ids1.has(p._id))).toBe(true);
    expect(p1.body.pagination.hasNextPage).toBe(true);
  });

  test('combined filters from the spec URL are all applied', async () => {
    const res = await list('?category=mens-clothing&subcategory=shirts&color=black&minPrice=500&maxPrice=2500&sort=price_asc&facets=true');
    expect(res.status).toBe(200);
    const { products } = res.body.data;
    expect(products.length).toBeGreaterThan(0);
    for (const p of products) {
      expect(p.colors).toContain('Black');
      expect(p.price).toBeGreaterThanOrEqual(50000);
      expect(p.price).toBeLessThanOrEqual(250000);
      expect(['men', 'unisex']).toContain(p.gender);
    }
    const prices = products.map((p) => p.price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(res.body.data.facets.filterDefinitions.map((f) => f.key)).toEqual(expect.arrayContaining(['size', 'gender', 'material']));
  });

  test('spec URL aliases (price-low-to-high) and size filter work', async () => {
    const res = await list('?category=fashion&size=M&sort=price-low-to-high');
    expect(res.body.data.appliedFilters.sort).toBe('price_asc');
    expect(res.body.data.products.every((p) => p.sizes.includes('M'))).toBe(true);
  });

  test('electronics expose RAM/storage facets, not apparel filters', async () => {
    const res = await list('?category=laptops&facets=true&limit=1');
    const keys = res.body.data.facets.filterDefinitions.map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['attr.ram', 'attr.storage']));
    expect(keys).not.toContain('size');
    expect(Object.keys(res.body.data.facets.attributes)).toContain('ram');
  });

  test('rating, discount and availability filters', async () => {
    const res = await list('?minRating=4&minDiscount=20&inStock=true&limit=50');
    for (const p of res.body.data.products) {
      expect(p.rating.average).toBeGreaterThanOrEqual(4);
      expect(p.discountPercent).toBeGreaterThanOrEqual(20);
      expect(p.totalStock).toBeGreaterThan(0);
    }
  });

  test('unknown category is reported, not silently applied', async () => {
    const res = await list('?category=spaceships');
    expect(res.body.meta.invalidFilters[0]).toMatchObject({ filter: 'category', value: 'spaceships' });
  });
});

describe('Search', () => {
  const search = (q) => api().get(`/api/v1/products/search?q=${encodeURIComponent(q)}&limit=20`);

  test('"black t-shirt" → colour + category', async () => {
    const res = await search('black t-shirt');
    expect(res.body.data.appliedFilters.category).toBe('t-shirts');
    expect(res.body.data.products.every((p) => p.colors.includes('Black'))).toBe(true);
  });

  test('"Nike running shoes" → brand + category', async () => {
    const res = await search('Nike running shoes');
    expect(res.body.data.appliedFilters.brands).toEqual(['nike']);
    expect(res.body.data.products.length).toBeGreaterThan(0);
    expect(res.body.data.products.every((p) => p.brandName === 'Nike')).toBe(true);
  });

  test('"laptop with 16GB RAM" → attribute filter', async () => {
    const res = await search('laptop with 16GB RAM');
    expect(res.body.data.appliedFilters.attrs.ram).toEqual(['16GB']);
    expect(res.body.pagination.total).toBeGreaterThan(0);
  });

  test('"wireless headphones under 2000" → category + price', async () => {
    const res = await search('wireless headphones under 2000');
    expect(res.body.data.appliedFilters.maxPrice).toBe(2000);
    expect(res.body.data.products.every((p) => p.price <= 200000)).toBe(true);
  });

  test("\"women's cotton kurta\" → gender + material + category", async () => {
    const res = await search("women's cotton kurta");
    const f = res.body.data.appliedFilters;
    expect(f.gender).toBe('women');
    expect(f.materials).toEqual(['Cotton']);
  });

  test('typo tolerance and synonyms', async () => {
    const typo = await search('sneekers');
    expect(typo.body.meta.corrections[0]).toMatchObject({ from: 'sneekers', to: 'sneakers' });
    expect(typo.body.pagination.total).toBeGreaterThan(0);
    const syn = await search('mobile phones');
    expect(syn.body.data.appliedFilters.category).toBe('smartphones');
  });

  test('SKU search', async () => {
    const Product = require('../src/models/Product');
    const p = await Product.findOne().lean();
    const res = await search(p.variants[0].sku);
    expect(res.body.data.products[0]._id).toBe(String(p._id));
  });

  test('autocomplete suggestions', async () => {
    const res = await api().get('/api/v1/products/suggest?q=run');
    expect(res.body.data.products.length + res.body.data.categories.length).toBeGreaterThan(0);
  });
});

describe('Product detail & categories', () => {
  test('detail, related and reviews endpoints', async () => {
    const first = (await list('?limit=1')).body.data.products[0];
    const d = await api().get(`/api/v1/products/${first.slug}`);
    expect(d.status).toBe(200);
    expect(d.body.data.breadcrumbs.length).toBeGreaterThan(0);
    const rel = await api().get(`/api/v1/products/${first._id}/related`);
    expect(rel.body.data.every((p) => p._id !== first._id)).toBe(true);
    await api().get(`/api/v1/products/${first._id}/reviews`).expect(200);
  });

  test('category tree is dynamic and admin CRUD works', async () => {
    const tree = await api().get('/api/v1/categories');
    expect(tree.body.data.length).toBeGreaterThanOrEqual(8);
    const admin = await staffToken();
    const fashion = tree.body.data.find((c) => c.slug === 'fashion');
    const created = await api().post('/api/v1/admin/categories').set(auth(admin)).send({ name: 'Swimwear', parent: fashion._id });
    expect(created.status).toBe(201);
    expect(created.body.data.level).toBe(1);
    await api().patch(`/api/v1/admin/categories/${created.body.data._id}`).set(auth(admin)).send({ isActive: false }).expect(200);
    const after = await api().get('/api/v1/categories');
    expect(after.body.data.find((c) => c.slug === 'fashion').children.some((c) => c.slug === 'swimwear')).toBe(false);
    await api().delete(`/api/v1/admin/categories/${created.body.data._id}`).set(auth(admin)).expect(200);
  });

  test('admin product create with variants, then searchable; soft delete hides it', async () => {
    const admin = await staffToken();
    const Category = require('../src/models/Category');
    const Brand = require('../src/models/Brand');
    const [cat, brand] = await Promise.all([Category.findOne({ slug: 'shirts' }), Brand.findOne({ slug: 'urbanedge' })]);
    const res = await api().post('/api/v1/admin/products').set(auth(admin)).send({
      name: 'Test Zebra Linen Shirt', sku: 'TEST-ZEB-001', category: String(cat._id), brand: String(brand._id), gender: 'men',
      attributes: { material: 'Linen', fit: 'Regular' },
      variants: [{ sku: 'TEST-ZEB-001-WHT-M', size: 'M', color: 'White', price: 149900, compareAtPrice: 199900, stock: 5 }, { sku: 'TEST-ZEB-001-WHT-L', size: 'L', color: 'White', price: 149900, compareAtPrice: 199900, stock: 0 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.totalStock).toBe(5);
    expect(res.body.data.discountPercent).toBe(25);
    const found = await api().get('/api/v1/products/search?q=zebra');
    expect(found.body.data.products.some((p) => p.sku === 'TEST-ZEB-001')).toBe(true);
    // duplicate SKU rejected
    const dup = await api().post('/api/v1/admin/products').set(auth(admin)).send({ name: 'Another', sku: 'TEST-ZEB-002', category: String(cat._id), brand: String(brand._id), variants: [{ sku: 'TEST-ZEB-001-WHT-M', price: 100, stock: 1 }] });
    expect(dup.status).toBe(409);
    await api().delete(`/api/v1/admin/products/${res.body.data._id}`).set(auth(admin)).expect(200);
    await api().get(`/api/v1/products/${res.body.data.slug}`).expect(404);
  });

  test('CSV import returns row-level errors', async () => {
    const admin = await staffToken();
    const csv = 'name,sku,brand,category,gender,shortDescription,description,price,compareAtPrice,stock,sizes,colors,images,tags,attributes,status,isFeatured,isBestseller\n'
      + 'Import Tee,IMP-TEE-001,urbanedge,t-shirts,men,Short,Long,499,799,10,S|M,Black,https://example.com/a.jpg,tee,material:Cotton,active,false,false\n'
      + 'Bad Row,IMP-BAD-001,nobrand,t-shirts,men,,,-5,10,1,,,,,,active,false,false\n';
    const res = await api().post('/api/v1/admin/products/import').set(auth(admin)).attach('file', Buffer.from(csv), { filename: 'p.csv', contentType: 'text/csv' });
    expect(res.status).toBe(200);
    expect(res.body.data.created).toBe(1);
    expect(res.body.data.errors[0].row).toBe(3);
    expect(res.body.data.errors[0].errors.join(' ')).toMatch(/unknown brand/);
  });
});
