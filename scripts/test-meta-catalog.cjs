/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
function load(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, { exports, URL, Response, process: { env: {} }, console: { error() {} }, require(name) {
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected import ${name}`);
  } });
  return exports;
}
const feed = load('lib/meta-catalog.ts', { './format-price': load('lib/format-price.ts') });
const pixel = load('lib/meta-pixel.ts');
const product = { id: 'internal-123', slug: 'projector', name: 'A & B', description: '<p>Bright <b>picture</b></p>', mainImage: '/image.png?a=1&b=2', price: '₹15,990', quantity: 2 };
const origin = 'https://www.xelectron.com';
test('feed retailer ID equals browser event ID, with valid escaped data and INR pricing', () => {
  const event = pixel.metaCustomData({ items: [{ item_id: product.id, price: 15990, quantity: 1 }] });
  const xml = feed.metaCatalogXml([product], origin);
  assert.ok(xml.includes(`<g:id>${event.content_ids[0]}</g:id>`));
  assert.ok(xml.includes('<g:title>A &amp; B</g:title>'));
  assert.ok(xml.includes('<g:price>15990.00 INR</g:price>'));
  assert.ok(xml.includes('https://www.xelectron.com/image.png?a=1&amp;b=2'));
  assert.ok(xml.includes('<g:availability>in stock</g:availability>'));
  assert.ok(xml.includes('<g:description>Bright picture</g:description>'));
});
test('out-of-stock items retain their IDs and incomplete data fails the feed', () => {
  assert.ok(feed.metaCatalogXml([{ ...product, quantity: 0 }], origin).includes('out of stock'));
  assert.throws(() => feed.metaCatalogXml([{ ...product, price: '' }], origin));
  assert.throws(() => feed.metaCatalogXml([{ ...product, mainImage: 'javascript:alert(1)' }], origin));
});
function route(listProducts) {
  return load('app/meta-catalog.xml/route.ts', {
    '@/lib/server/controllers/products.controller': { listProducts },
    '@/lib/meta-catalog': feed, '@/lib/canonical': { SITE_URL: origin },
  });
}
test('endpoint returns fresh XML and refuses empty or failed replacement feeds', async () => {
  const response = await route(async () => [product]).GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/xml; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.ok((await response.text()).includes(product.id));
  for (const query of [async () => [], async () => { throw new Error('Database offline'); }]) {
    assert.equal((await route(query).GET()).status, 503);
  }
});
