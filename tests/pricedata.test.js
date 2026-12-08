import { test, expect, beforeEach } from 'vitest';
import { loadSealed, searchSealed, sealedById, loadHistory, seriesFor, catalogTime, _reset } from '../src/lib/pricedata.js';

const catalog = { updated: '2026-12-07', items: [
  { id: 1, name: '151 Booster Bundle', set: 'SV: Scarlet & Violet 151', cents: 16109 },
  { id: 2, name: '151 Elite Trainer Box', set: 'SV: Scarlet & Violet 151', cents: 9000 },
  { id: 3, name: 'Booster Bundle', set: 'SV: Paldean Fates', cents: 5000 },
] };

beforeEach(() => _reset());

test('searchSealed needs every word', () => {
  expect(searchSealed(catalog, 'booster bundle').map((i) => i.id)).toEqual([3, 1]);
  expect(searchSealed(catalog, '151 bundle').map((i) => i.id)).toEqual([1]);
  expect(searchSealed(catalog, '   ')).toEqual([]);
});

test('sealedById finds by product id', () => {
  expect(sealedById(catalog, 2).name).toBe('151 Elite Trainer Box');
  expect(sealedById(catalog, 99)).toBeNull();
  expect(sealedById(null, 1)).toBeNull();
});

test('sealedById builds a fresh index for a new catalog', () => {
  const a = { items: [{ id: 1, name: 'A' }] };
  const b = { items: [{ id: 1, name: 'B' }] };
  expect(sealedById(a, 1).name).toBe('A');
  expect(sealedById(a, '1').name).toBe('A');
  expect(sealedById(b, 1).name).toBe('B');
});

test('loadSealed returns null on 404', async () => {
  expect(await loadSealed('/', async () => new Response('', { status: 404 }))).toBeNull();
});

test('loadSealed memoizes a 404 until reset', async () => {
  let calls = 0;
  const f = async () => { calls++; return new Response('', { status: 404 }); };
  expect(await loadSealed('/', f)).toBeNull();
  expect(await loadSealed('/', f)).toBeNull();
  expect(calls).toBe(1);
  _reset();
  expect(await loadSealed('/', f)).toBeNull();
  expect(calls).toBe(2);
});

test('loadSealed marks network failure offline and retries next time', async () => {
  await expect(loadSealed('/', async () => { throw new TypeError('fail'); })).rejects.toMatchObject({ offline: true });
  expect(await loadSealed('/', async () => Response.json(catalog))).toEqual(catalog);
});

test('loadHistory fetches the product shard once', async () => {
  const urls = [];
  const f = async (u) => { urls.push(u); return Response.json({ v: 1, dates: ['2026-12-07'], series: { '502558:holofoil': [818] } }); };
  const h = await loadHistory(502558, '/base/', f);
  await loadHistory(502814, '/base/', f); // same shard 1e
  expect(urls).toEqual(['/base/data/prices/1e.json']);
  expect(seriesFor(h, 502558, 'holofoil')).toEqual({ dates: ['2026-12-07'], cents: [818] });
});

test('loadHistory returns null when missing or offline', async () => {
  expect(await loadHistory(1, '/', async () => new Response('', { status: 404 }))).toBeNull();
  expect(await loadHistory(2, '/', async () => { throw new TypeError('x'); })).toBeNull();
});

test('loadHistory memoizes a missing shard until reset', async () => {
  let calls = 0;
  const f = async () => { calls++; return new Response('', { status: 404 }); };
  expect(await loadHistory(1, '/', f)).toBeNull();
  expect(await loadHistory(257, '/', f)).toBeNull(); // also shard 01
  expect(calls).toBe(1);
  _reset();
  expect(await loadHistory(1, '/', f)).toBeNull();
  expect(calls).toBe(2);
});

test('no productId gives empty series', () => {
  expect(seriesFor({ v: 1, dates: ['2026-12-07'], series: {} }, undefined, 'normal')).toEqual({ dates: [], cents: [] });
  expect(seriesFor(null, 5, 'normal')).toEqual({ dates: [], cents: [] });
});

test('catalogTime stamps the day at the evening update', () => {
  expect(catalogTime({ updated: '2026-12-07' })).toBe('2026-12-07T20:00:00Z');
  expect(catalogTime(null)).toBeNull();
});
