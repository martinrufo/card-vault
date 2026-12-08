import 'fake-indexeddb/auto';
import { test, expect, vi, afterEach, beforeEach } from 'vitest';
import { render } from '../src/views/sealed.js';
import { _reset } from '../src/lib/pricedata.js';
import { _clearAll } from '../src/lib/store.js';

const CATALOG = { updated: '2026-12-07', items: [{ id: 502000, name: '151 Booster Bundle', set: 'SV: Scarlet & Violet 151', image: null, cents: 16109 }] };
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
beforeEach(async () => { await _clearAll(); vi.stubGlobal('fetch', async () => Response.json(CATALOG)); });
afterEach(() => { vi.unstubAllGlobals(); _reset(); document.body.replaceChildren(); });

const mount = async (getPiPrices) => {
  const el = document.createElement('div');
  document.body.append(el);
  await render(el, { id: '502000' }, { getPiPrices });
  await flush();
  return el;
};

test('sealed page shows the raw price and checks it against PokeInvest', async () => {
  const get = vi.fn(async () => ({ status: 'ok', data: { ungraded: { medianUsd: 240, sales: 9, newestSale: { date: '2026-12-05', usd: 230 } }, graded: [] } }));
  const el = await mount(get);
  expect(el.querySelector('.price-big').textContent).toBe('$161.09');
  expect(get).toHaveBeenCalledWith(502000, expect.objectContaining({ auto: false }));
  expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Sources disagree')).toBe(true);
});

test('sealed page without PokeInvest data shows no check', async () => {
  const el = await mount(vi.fn(async () => ({ status: 'nokey' })));
  expect(el.textContent).not.toContain('Sources disagree');
  expect(el.textContent).not.toContain('Check sources');
});
