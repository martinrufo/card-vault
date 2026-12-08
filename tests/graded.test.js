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
