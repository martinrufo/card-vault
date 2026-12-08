import 'fake-indexeddb/auto';
import { test, expect, vi, beforeEach } from 'vitest';
import { disagrees, cardmarketFor, crossCheck, getEurUsd } from '../src/lib/crosscheck.js';
import { _clearAll } from '../src/lib/store.js';

beforeEach(async () => { await _clearAll(); });

test('disagrees needs both 30% and $2', () => {
  expect(disagrees(10, 13.5)).toBe(true); // +35%, +$3.50
  expect(disagrees(3, 4.5)).toBe(false); // +50% but only $1.50
  expect(disagrees(100, 125)).toBe(false); // +$25 but 25%
  expect(disagrees(10, 6.5)).toBe(true); // −35%, −$3.50
});

test('cardmarketFor reads holo fields for reverse holo and ignores zero', () => {
  const card = { pricing: { cardmarket: { trend: 8.1, avg30: 7.88, 'trend-holo': 0, updated: 'u' } } };
  expect(cardmarketFor(card, 'holofoil')).toEqual({ eur: 8.1, avg30: 7.88, updated: 'u' });
  expect(cardmarketFor(card, 'reverse-holofoil')).toBeNull();
  expect(cardmarketFor({ pricing: {} }, 'normal')).toBeNull();
});

test('crossCheck flags when one reference disagrees', () => {
  const r = crossCheck({ tcgplayer: { usd: 10 }, pokeinvest: { usd: 10.5, sales: 12 }, cardmarket: { usd: 15 } });
  expect(r.disagree).toBe(true);
  expect(r.refs.map((x) => x.source)).toEqual(['TCGplayer', 'PokeInvest sold', 'Cardmarket trend']);
});

test('crossCheck agreeing references do not flag', () => {
  expect(crossCheck({ tcgplayer: { usd: 10 }, pokeinvest: { usd: 11, sales: 3 }, cardmarket: null }).disagree).toBe(false);
});

test('crossCheck without TCGplayer never flags', () => {
  expect(crossCheck({ tcgplayer: null, pokeinvest: { usd: 5 }, cardmarket: null }).disagree).toBe(false);
});

test('getEurUsd caches per day', async () => {
  const f = vi.fn(async () => Response.json({ base: 'EUR', date: '2026-12-07', rates: { USD: 1.0865 } }));
  expect(await getEurUsd({ now: new Date('2026-12-07T09:00:00Z'), fetchFn: f })).toEqual({ rate: 1.0865, date: '2026-12-07' });
  expect(await getEurUsd({ now: new Date('2026-12-07T18:00:00Z'), fetchFn: f })).toEqual({ rate: 1.0865, date: '2026-12-07' });
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0][0]).toBe('https://api.frankfurter.dev/v1/latest?from=EUR&to=USD');
});

test('getEurUsd offline keeps the stale rate and the day it was fetched', async () => {
  const f = vi.fn(async () => Response.json({ base: 'EUR', date: '2026-12-07', rates: { USD: 1.0865 } }));
  await getEurUsd({ now: new Date('2026-12-07T09:00:00Z'), fetchFn: f });
  const off = async () => { throw new TypeError('offline'); };
  expect(await getEurUsd({ now: new Date('2026-12-09T09:00:00Z'), fetchFn: off })).toEqual({ rate: 1.0865, date: '2026-12-07' });
});

test('getEurUsd with nothing cached and offline is null', async () => {
  expect(await getEurUsd({ fetchFn: async () => { throw new TypeError('x'); } })).toBeNull();
});
