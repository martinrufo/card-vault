import { describe, it, expect } from 'vitest';
import { portfolioTotals, itemKey } from '../src/lib/totals.js';

describe('portfolioTotals', () => {
  it('sums priced lines and counts unpriced ones', () => {
    const items = [
      { cardId: 'a', variant: 'normal', qty: 2 },
      { cardId: 'b', variant: 'holofoil', qty: 1 },
    ];
    const prices = new Map([[itemKey(items[0]), 0.42], [itemKey(items[1]), null]]);
    expect(portfolioTotals(items, prices)).toEqual({ total: 0.84, unpriced: 1, cards: 3 });
  });
  it('counts unpriced copies, not entries', () => {
    expect(portfolioTotals([{ cardId: 'x', variant: 'normal', qty: 3 }], new Map())).toEqual({ total: 0, unpriced: 3, cards: 3 });
  });
  it('avoids floating point drift', () => {
    const items = [1, 2, 3].map((i) => ({ cardId: 'c' + i, variant: 'normal', qty: 1 }));
    const prices = new Map(items.map((it) => [itemKey(it), 0.1]));
    expect(portfolioTotals(items, prices).total).toBe(0.3);
  });
});

describe('itemKey', () => {
  it('is cardId|variant for raw cards (same as v1)', () => expect(itemKey({ cardId: 'a', variant: 'normal' })).toBe('a|normal'));
  it('adds the grade for graded cards', () =>
    expect(itemKey({ cardId: 'a', variant: 'normal', grade: { company: 'PSA', grade: 10 } })).toBe('a|normal|PSA-10'));
  it('adds the cert when there is one', () =>
    expect(itemKey({ cardId: 'a', variant: 'normal', grade: { company: 'PSA', grade: 10, cert: '123' } })).toBe('a|normal|PSA-10|123'));
});
