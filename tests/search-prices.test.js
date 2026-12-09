import 'fake-indexeddb/auto';
import { test, expect, beforeEach, vi } from 'vitest';
import { render } from '../src/views/search.js';
import { _clearAll } from '../src/lib/store.js';
import { _resetSetsCache } from '../src/lib/tcgdex.js';

const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const img = (p) => `https://assets.tcgdex.net/en/${p}`;
const detail = (id, name, localId, setId, setName, marketPrice) => ({
  id, name, localId, image: img(`${setId}/${localId}`), rarity: 'Rare',
  set: { id: setId, name: setName, cardCount: { official: 102 } },
  variants: { holo: true },
  pricing: { tcgplayer: { updated: new Date().toISOString(), holofoil: { marketPrice, midPrice: marketPrice } } },
});

beforeEach(async () => {
  await _clearAll();
  _resetSetsCache();
  localStorage.clear();
  const routes = [
    [/^\/cards\?name=/, [
      { id: 'base1-4', localId: '4', name: 'Charizard', image: img('base/base1/4') },
      { id: 'sv03.5-199', localId: '199', name: 'Charizard ex', image: img('sv/sv03.5/199') },
    ]],
    ['/sets', [
      { id: 'base1', name: 'Base Set', cardCount: { official: 102 } },
      { id: 'sv03.5', name: '151', cardCount: { official: 165 } },
    ]],
    ['/series/tcgp', { sets: [] }],
    ['/cards/base1-4', detail('base1-4', 'Charizard', '4', 'base1', 'Base Set', 971.13)],
    ['/cards/sv03.5-199', detail('sv03.5-199', 'Charizard ex', '199', 'sv03.5', '151', 299.58)],
  ];
  globalThis.fetch = vi.fn(async (url) => {
    const path = String(url).replace('https://api.tcgdex.net/v2/en', '');
    for (const [pattern, body] of routes) {
      if (typeof pattern === 'string' ? path === pattern : pattern.test(path)) {
        return { ok: true, status: 200, json: async () => body };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
});

test('name search tiles gain TCGplayer prices, oldest sort surfaces Base Set', async () => {
  const el = document.createElement('div');
  document.body.replaceChildren(el);
  render(el, { q: 'charizard' });
  await flush();
  const metas = () => [...el.querySelectorAll('.tile .t-meta')].map((e) => e.textContent);
  // Newest first by default, both priced.
  expect(metas()[0]).toContain('151');
  expect(metas()[0]).toContain('$299.58');
  expect(metas()[1]).toContain('Base Set');
  expect(metas()[1]).toContain('$971.13');
  // Oldest first: Base Set leads, price kept from the cache.
  [...el.querySelectorAll('.seg button')].find((b) => b.textContent === 'Oldest sets').click();
  await flush();
  expect(metas()[0]).toContain('Base Set');
  expect(metas()[0]).toContain('$971.13');
});

test('empty search offers recent and popular chips', async () => {
  localStorage.setItem('cv-recent-searches', JSON.stringify(['umbreon']));
  const el = document.createElement('div');
  document.body.replaceChildren(el);
  render(el, {});
  await flush();
  const chips = [...el.querySelectorAll('.search-chip')].map((b) => b.textContent);
  expect(chips[0]).toBe('umbreon');
  expect(chips).toContain('Charizard');
});
