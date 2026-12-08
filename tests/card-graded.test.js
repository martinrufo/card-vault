import 'fake-indexeddb/auto';
import { test, describe, expect, vi, beforeEach } from 'vitest';
import { render } from '../src/views/card.js';
import { _clearAll, addItem, updateItem, getItem } from '../src/lib/store.js';
import { itemKey } from '../src/lib/totals.js';
import { setChecking, getChecking, _reset as _resetChecking } from '../src/lib/checking.js';

const CARD = {
  id: 'sv03.5-006', name: 'Charizard ex', number: '006', rarity: 'Double rare', image: null,
  set: { id: 'sv03.5', name: '151', official: 165 },
  pricing: { tcgplayer: { updated: '2026-12-07T15:42:21Z', holofoil: { productId: 502558, marketPrice: 7.75 } } },
};
const PI = {
  name: 'Charizard ex #006', setName: '151', pageUrl: 'https://www.pokeinvest.io/card/x',
  ungraded: { medianUsd: 8.4, sales: 140, windowDays: 30, newestSale: { date: '2026-12-06', usd: 8.1 } },
  graded: [
    { grader: 'PSA', grade: 10, medianUsd: 61.5, lowUsd: 52, highUsd: 75, sales: 23, windowDays: 30, newestDate: '2026-11-30' },
    { grader: 'PSA', grade: 9, medianUsd: 22, lowUsd: 18, highUsd: 27, sales: 41, windowDays: 30, newestDate: '2026-12-04' },
    { grader: 'CGC', grade: 10, medianUsd: 48, lowUsd: 40, highUsd: 55, sales: 5, windowDays: 60, newestDate: '2026-11-20' },
  ],
};
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const mount = async (card, getPiPrices, extra = {}) => {
  const el = document.createElement('div');
  document.body.replaceChildren(el, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el, { id: card.id }, { loadCard: async () => ({ card, stale: false }), getPiPrices, ...extra });
  await flush();
  return el;
};
const chip = (el, k) => [...el.querySelectorAll('.chip')].find((c) => c.querySelector('.k')?.textContent === k);

beforeEach(async () => { await _clearAll(); });

test('card shows PSA 10 chip with source, sales and attribution', async () => {
  const el = await mount(CARD, vi.fn(async () => ({ status: 'ok', data: PI, fetchedAt: '2026-12-07T00:00:00Z' })));
  expect(chip(el, 'Raw').textContent).toContain('$7.75');
  expect(chip(el, 'PSA 10').textContent).toContain('$61.50');
  expect(chip(el, 'PSA 10').textContent).toContain('PokeInvest · 23 sales');
  expect(chip(el, 'PSA 9').textContent).toContain('$22.00');
  expect(el.textContent).toContain('CGC 10');
  const link = [...el.querySelectorAll('a')].find((a) => a.textContent.includes('Prices by PokeInvest'));
  expect(link.getAttribute('href')).toBe('https://www.pokeinvest.io');
});

test('the page asks PokeInvest on demand by product id', async () => {
  const get = vi.fn(async () => ({ status: 'ok', data: PI }));
  await mount(CARD, get);
  expect(get).toHaveBeenCalledWith(502558, expect.objectContaining({ auto: false }));
});

test('card without productId offers search, makes no id call', async () => {
  const get = vi.fn();
  const card = { ...CARD, pricing: { tcgplayer: { updated: 'x', holofoil: { marketPrice: 7.75 } } } };
  const el = await mount(card, get);
  expect(get).not.toHaveBeenCalled();
  expect(el.textContent).toContain('Find on PokeInvest');
});

test('no key shows the add-key line and empty chips invite entry', async () => {
  const el = await mount(CARD, vi.fn(async () => ({ status: 'nokey' })));
  expect(el.textContent).toContain('Add a free PokeInvest key in Vault settings for graded prices.');
  expect(chip(el, 'PSA 10').textContent).toContain('Add price');
  expect(chip(el, 'PSA 9').textContent).not.toContain('$');
  expect(el.textContent).not.toContain('null');
});

test('an owner entry wins over PokeInvest', async () => {
  const el = await mount(CARD, vi.fn(async () => ({ status: 'ok', data: PI })));
  const input = el.querySelector('input[aria-label="PSA 10 sold price"]');
  input.value = '120';
  input.dispatchEvent(new Event('change'));
  await flush();
  expect(chip(el, 'PSA 10').textContent).toContain('$120.00');
  expect(chip(el, 'PSA 10').textContent).toContain('Your entry');
});

test('an unmeasured card asks for centering before showing grading gains', async () => {
  const el = await mount(CARD, vi.fn(async () => ({ status: 'ok', data: PI })));
  expect(el.textContent).toContain('Before measuring: Measure centering first');
  expect(el.textContent).not.toContain('Could gain');
});

test('a failed PokeInvest lookup shows an error instead of an unhandled rejection', async () => {
  const el = await mount(CARD, vi.fn(async () => { throw new Error('boom'); }));
  expect(el.textContent).toContain("Couldn't reach PokeInvest");
  expect(el.textContent).not.toContain('loading');
});

test('a bad key or the monthly limit shows one line', async () => {
  let el = await mount(CARD, vi.fn(async () => ({ status: 'badkey' })));
  expect(el.textContent).toContain('PokeInvest key not accepted.');
  el = await mount(CARD, vi.fn(async () => ({ status: 'limit' })));
  expect(el.textContent).toContain('PokeInvest monthly limit reached.');
});

test('picking a search result remembers the match', async () => {
  const get = vi.fn(async (ref) => (ref === 'pi_1' ? { status: 'ok', data: PI } : { status: 'none' }));
  const searchPi = vi.fn(async () => [{ id: 'pi_1', name: 'Charizard ex #006', number: '006', set: '151', type: 'card' }]);
  const el = await mount(CARD, get, { searchPi });
  [...el.querySelectorAll('button, a')].find((b) => b.textContent.includes('Find on PokeInvest')).click();
  await flush();
  [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes('Charizard ex #006')).click();
  await flush();
  expect(get).toHaveBeenLastCalledWith('pi_1', expect.anything());
  const { getSettings } = await import('../src/lib/store.js');
  expect((await getSettings()).piMatch).toEqual({ 'sv03.5-006': 'pi_1' });
  expect(chip(el, 'PSA 10').textContent).toContain('$61.50');
});

test('sources disagree marker opens the three figures', async () => {
  const far = { ...PI, ungraded: { ...PI.ungraded, medianUsd: 15 } };
  const card = { ...CARD, pricing: { ...CARD.pricing, cardmarket: { trend: 8.1, avg30: 7.9, updated: '2026-12-07T15:42:06Z' } } };
  const el = await mount(card, vi.fn(async () => ({ status: 'ok', data: far })), { getEurUsd: async () => ({ rate: 1.0865, date: '2026-12-07' }) });
  const pill = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Sources disagree');
  expect(pill).toBeTruthy();
  pill.click();
  const sheet = document.querySelector('.sheet');
  expect(sheet.textContent).toContain('PokeInvest sold');
  expect(sheet.textContent).toContain('$15.00');
  expect(sheet.textContent).toContain('140 sales');
  expect(sheet.textContent).toContain('Cardmarket trend');
  expect(sheet.textContent).toContain('€8.10 at 1.0865');
  expect(sheet.textContent).toContain('$8.80');
});

test('agreeing sources show a quiet check link instead', async () => {
  const el = await mount(CARD, vi.fn(async () => ({ status: 'ok', data: PI })), { getEurUsd: async () => null });
  expect(el.textContent).not.toContain('Sources disagree');
  expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Check sources')).toBe(true);
});

test('price history chart for the current version', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const loadHistory = vi.fn(async () => ({ v: 1, dates: [yesterday, today], series: { '502558:holofoil': [700, 775] } }));
  const el = await mount(CARD, vi.fn(async () => ({ status: 'nokey' })), { loadHistory });
  expect(loadHistory).toHaveBeenCalledWith(502558);
  expect(el.querySelector('.chart path')).toBeTruthy();
  expect(el.textContent).toContain('+$0.75');
});

const TWO = {
  ...CARD,
  pricing: { tcgplayer: { updated: CARD.pricing.tcgplayer.updated, holofoil: { productId: 502558, marketPrice: 7.75 }, 'reverse-holofoil': { productId: 777, marketPrice: 12.5 } } },
};

test('switching versions updates the price', async () => {
  const el = await mount(TWO, vi.fn(async () => ({ status: 'nokey' })));
  [...el.querySelectorAll('.seg button')].find((b) => b.textContent === 'Reverse holo').click();
  await flush();
  expect(el.querySelector('.price-big').textContent).toBe('$12.50');
});

test('after a version switch the old version graded figures are not shown', async () => {
  let release;
  const get = vi.fn(async (ref) => (ref === 502558 ? { status: 'ok', data: PI } : new Promise((r) => { release = r; })));
  const el = await mount(TWO, get);
  expect(chip(el, 'PSA 10').textContent).toContain('$61.50');
  [...el.querySelectorAll('.seg button')].find((b) => b.textContent === 'Reverse holo').click();
  await flush();
  expect(chip(el, 'PSA 10').textContent).not.toContain('$61.50');
  release({ status: 'none' });
});

describe('centering on the card page', () => {
  const okPi = () => vi.fn(async () => ({ status: 'ok', data: PI }));
  const panel = (el) => [...el.querySelectorAll('.panel')].find((p) => p.querySelector('h2')?.textContent === 'Worth grading?');
  const linkText = (el, t) => [...el.querySelectorAll('a')].find((a) => a.textContent === t);
  const C10 = { front: { lr: [55, 45], tb: [50, 50] }, ceiling: 10, wear: 'clean' };
  beforeEach(() => _resetChecking());

  test('a just-checking measurement gives the verdict, marked Not saved', async () => {
    setChecking(CARD.id, 'holofoil', C10);
    const el = await mount(CARD, okPi());
    expect(panel(el).textContent).toContain('Not saved');
    expect(panel(el).textContent).not.toContain('Measure centering first');
  });

  test('a check for another version is ignored', async () => {
    setChecking(CARD.id, 'normal', C10);
    const el = await mount(CARD, okPi());
    expect(panel(el).textContent).toContain('Measure centering first');
  });

  test('saved centering wins over a check', async () => {
    const it = await addItem(CARD, 'holofoil');
    await updateItem(itemKey(it), { centering: { ...C10, ceiling: 9 } });
    setChecking(CARD.id, 'holofoil', C10);
    const el = await mount(CARD, okPi());
    expect(panel(el).textContent).toContain('max PSA 9');
    expect(panel(el).textContent).not.toContain('Not saved');
  });

  test('the grading panel comes before the price chart', async () => {
    const el = await mount(CARD, okPi());
    const chartSlot = el.querySelector('.chart-slot');
    expect(panel(el).compareDocumentPosition(chartSlot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('centering row offers measure, then re-measure, and nothing else', async () => {
    const href = '#/center/sv03.5-006?variant=holofoil';
    let el = await mount(CARD, okPi());
    expect(linkText(el, 'Measure centering').getAttribute('href')).toBe(href);
    const it = await addItem(CARD, 'holofoil');
    await updateItem(itemKey(it), { centering: C10 });
    el = await mount(CARD, okPi());
    expect(linkText(el, 'Re-measure').getAttribute('href')).toBe(href);
    expect([...el.querySelectorAll('a, button')].some((b) => b.textContent === 'Check centering')).toBe(false);
  });

  test('adding after a check saves it onto the new entry', async () => {
    setChecking(CARD.id, 'holofoil', C10);
    const el = await mount(CARD, okPi());
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Add to Vault').click();
    await flush();
    expect((await getItem('sv03.5-006|holofoil')).centering.ceiling).toBe(10);
    expect(getChecking(CARD.id, 'holofoil')).toBeNull();
  });
});
