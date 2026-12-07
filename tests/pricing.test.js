import { describe, it, expect } from 'vitest';
import raw from './fixtures/swsh3-136.json';
import { toCardInfo } from '../src/lib/tcgdex.js';
import { priceFor, priceVariants, defaultVariant } from '../src/lib/pricing.js';
import { priceSource } from '../src/ui/price.js';

const card = toCardInfo(raw);

describe('priceFor', () => {
  it('uses TCGplayer market price per variant', () => {
    expect(priceFor(card, 'normal').usd).toBe(0.26);
    expect(priceFor(card, 'reverse-holofoil').usd).toBe(0.42);
    expect(priceFor(card, 'normal').source).toBe('TCGplayer');
    expect(priceFor(card, 'normal').updated).toBe('2026-12-07T15:42:19.282Z');
  });
  it('falls back to mid price when market is missing', () => {
    const c = { ...card, pricing: { tcgplayer: { updated: 'x', holofoil: { marketPrice: null, midPrice: 1.5 } } } };
    expect(priceFor(c, 'holofoil').usd).toBe(1.5);
    expect(priceFor(c, 'holofoil').kind).toBe('mid');
    expect(priceSource(priceFor(c, 'holofoil'))).toMatch(/^Raw · TCGplayer mid/);
    expect(priceSource(priceFor(card, 'normal'))).toMatch(/^Raw · TCGplayer market/);
  });
  it('returns null when there is no price', () => {
    expect(priceFor({ ...card, pricing: null }, 'normal')).toBeNull();
    expect(priceFor(card, 'holofoil')).toBeNull();
    const c = { ...card, pricing: { tcgplayer: { normal: { marketPrice: null, midPrice: null } } } };
    expect(priceFor(c, 'normal')).toBeNull();
  });
});

describe('priceVariants', () => {
  it('lists priced variants without metadata keys', () => {
    expect(priceVariants(card)).toEqual(['normal', 'reverse-holofoil']);
    expect(priceVariants({ pricing: null })).toEqual([]);
  });
  it('defaults to holo, then normal, then reverse', () => {
    expect(defaultVariant(card)).toBe('normal');
    expect(defaultVariant({ pricing: { tcgplayer: { 'reverse-holofoil': {}, holofoil: {} } } })).toBe('holofoil');
    expect(defaultVariant({ pricing: { tcgplayer: { '1st-edition-holofoil': {} } } })).toBe('1st-edition-holofoil');
    expect(defaultVariant({ pricing: null, variants: ['normal'] })).toBe('normal');
  });
});
