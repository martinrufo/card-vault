import { test, expect, vi, afterEach } from 'vitest';
import { render } from '../src/views/search.js';
import { _reset } from '../src/lib/pricedata.js';

const flush = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => { vi.unstubAllGlobals(); _reset(); });

test('sealed search with no catalog shows the not-available line', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
  const el = document.createElement('div');
  render(el, { kind: 'sealed', q: 'bundle' });
  await flush(); await flush();
  expect(el.textContent).toContain("Sealed prices aren't available yet.");
});

test('sealed search lists matching products with prices', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ updated: '2026-12-07', items: [
    { id: 502000, name: '151 Booster Bundle', set: 'SV: Scarlet & Violet 151', image: null, cents: 16109 },
    { id: 3, name: 'Elite Trainer Box', set: 'SV: Paldean Fates', image: null, cents: 5000 },
  ] }));
  const el = document.createElement('div');
  render(el, { kind: 'sealed', q: 'bundle' });
  await flush(); await flush();
  const tiles = el.querySelectorAll('a.tile');
  expect(tiles).toHaveLength(1);
  expect(tiles[0].getAttribute('href')).toBe('#/sealed/502000');
  expect(tiles[0].textContent).toContain('$161.09');
});

test('sealed search offline offers retry', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
  const el = document.createElement('div');
  render(el, { kind: 'sealed', q: 'bundle' });
  await flush(); await flush();
  expect(el.textContent).toContain('Offline. Sealed search needs the price file once.');
});
