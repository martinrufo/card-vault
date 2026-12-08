import { test, expect } from 'vitest';
import { productIdFor, piRefFor, chipValue } from '../src/lib/graded.js';

const card = { id: 'sv03.5-006', pricing: { tcgplayer: { holofoil: { productId: 502558 } } } };

test('productIdFor reads the TCGplayer product id of a version', () => {
  expect(productIdFor(card, 'holofoil')).toBe(502558);
  expect(productIdFor(card, 'normal')).toBeNull();
  expect(productIdFor({ id: 'x' }, 'normal')).toBeNull();
});

test('chipValue prefers the owner entry', () => {
  expect(chipValue({ own: 120, pi: { medianUsd: 95, sales: 4, newestDate: '2026-11-30' } })).toEqual({ usd: 120, source: 'yours' });
  expect(chipValue({ own: null, pi: { medianUsd: 95, sales: 4, newestDate: '2026-11-30' } })).toEqual({ usd: 95, source: 'PokeInvest', sales: 4, date: '2026-11-30' });
  expect(chipValue({ own: null, pi: null })).toEqual({ usd: null, source: null });
});

test('piRefFor uses a remembered match first', () => {
  expect(piRefFor(card, 'holofoil', {})).toBe(502558);
  expect(piRefFor(card, 'holofoil', { 'sv03.5-006': 'pi_45353' })).toBe('pi_45353');
  expect(piRefFor({ id: 'x', pricing: {} }, 'normal', {})).toBeNull();
});

import { gradedEntryPrice, refreshGraded } from '../src/lib/graded.js';
import { vi } from 'vitest';

const item = { cardId: 'c', variant: 'holofoil', qty: 1, grade: { company: 'PSA', grade: 10 } };
const pi = { fetchedAt: '2026-12-01T00:00:00Z', data: { graded: [{ grader: 'PSA', grade: 10, medianUsd: 95, sales: 4, newestDate: '2026-11-30' }] } };

test('graded entry uses PokeInvest grade price with its date', () => {
  expect(gradedEntryPrice(item, pi)).toEqual({ usd: 95, source: 'PokeInvest', asOf: '2026-11-30' });
});

test('owner value wins for a graded entry', () => {
  expect(gradedEntryPrice({ ...item, myValue: 120 }, pi)).toEqual({ usd: 120, source: 'yours', asOf: null });
});

test('graded entry without a graded price is unpriced, not raw', () => {
  expect(gradedEntryPrice({ ...item, grade: { company: 'BGS', grade: 9.5 } }, pi)).toEqual({ usd: null, source: null, asOf: null });
  expect(gradedEntryPrice(item, null)).toEqual({ usd: null, source: null, asOf: null });
});

test('refreshGraded skips raw entries and caps network calls', async () => {
  const graded = Array.from({ length: 12 }, (_, i) => ({ cardId: `c${i}`, variant: 'holofoil', qty: 1, grade: { company: 'PSA', grade: 10 } }));
  const raw = [{ cardId: 'r1', variant: 'normal', qty: 1 }, { cardId: 'r2', variant: 'normal', qty: 1 }];
  const cardFor = (id) => ({ id, pricing: { tcgplayer: { holofoil: { productId: Number(id.slice(1)) + 1000 }, normal: { productId: 5 } } } });
  const getPi = vi.fn(async () => pi);
  // c0 was refreshed most recently, c11 longest ago; c3 is fresh (served from the cache, no network).
  const cachedAt = vi.fn(async (ref) => (ref === 1003 ? '2026-12-06T00:00:00Z' : new Date(Date.UTC(2026, 10, 20 - (ref - 1000))).toISOString()));
  const out = await refreshGraded([...graded, ...raw], { cardFor, now: new Date('2026-12-07T00:00:00Z'), getPi, cachedAt });
  const refs = getPi.mock.calls.map((c) => c[0]);
  expect(refs).not.toContain(5);
  expect(refs).toContain(1003);
  expect(refs.filter((r) => r !== 1003)).toHaveLength(10);
  expect(refs).not.toContain(1000); // the most recently refreshed stale one waits for next time
  expect(getPi.mock.calls.every((c) => c[1].auto === true)).toBe(true);
  expect(out.get('c11|holofoil|PSA-10')).toEqual(pi);
});

test('refreshGraded refreshes stale entries through a small pool', async () => {
  const graded = Array.from({ length: 10 }, (_, i) => ({ cardId: `c${i}`, variant: 'holofoil', qty: 1, grade: { company: 'PSA', grade: 10 } }));
  const cardFor = (id) => ({ id, pricing: { tcgplayer: { holofoil: { productId: Number(id.slice(1)) + 1000 } } } });
  let inFlight = 0;
  let peak = 0;
  const getPi = vi.fn(async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return pi;
  });
  const cachedAt = vi.fn(async () => '2026-11-01T00:00:00Z');
  const out = await refreshGraded(graded, { cardFor, now: new Date('2026-12-07T00:00:00Z'), getPi, cachedAt });
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(4);
  expect(out.size).toBe(10);
});
