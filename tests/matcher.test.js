import { describe, it, expect, afterEach } from 'vitest';
import { topMatches, decide, loadIndex, DEFAULT_THRESHOLDS, AUTO_ADD_ENABLED } from '../src/lib/matcher.js';
import { packIndex, unpackIndex } from '../src/lib/cardindex.js';
import { img, fp, transform } from './helpers/synth.js';

function indexOf(n, make = (s) => fp(img(s))) {
  const entries = [];
  for (let s = 1; s <= n; s++) entries.push({ id: `c${s}`, fp: make(s) });
  const { json, bin } = packIndex(entries);
  return unpackIndex(json, bin.buffer);
}

const idx = indexOf(500);
const query = (s) => fp(transform(img(s), { gain: 0.8, offset: 15, tint: [6, 0, -6], shiftX: 0.01, blur: 1 }));
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe('matcher', () => {
  it('finds the true card first among 500', () => expect(topMatches(idx, query(42))[0].id).toBe('c42'));
  it('returns k matches sorted by score', () => {
    const m = topMatches(idx, query(42), 5);
    expect(m).toHaveLength(5);
    for (let i = 1; i < m.length; i++) expect(m[i - 1].score).toBeGreaterThanOrEqual(m[i].score);
  });
  it('is high when picture and number agree', () =>
    expect(decide({ matches: topMatches(idx, query(42)), ocrIds: ['c42', 'c7'] }).confidence).toBe('high'));
  it('is high on a strong, clear picture alone, but not confirmed by the number', () => {
    const r = decide({ matches: [{ id: 'c1', score: 0.95 }, { id: 'c2', score: 0.7 }], ocrIds: [] });
    expect(r).toEqual({ ids: ['c1', 'c2'], confidence: 'high', confirmed: false });
  });
  it('is confirmed only when the number agrees with the picture', () =>
    expect(decide({ matches: topMatches(idx, query(42)), ocrIds: ['c42'] }).confirmed).toBe(true));
  it('is not high when the top two are too close', () => {
    const r = decide({ matches: [{ id: 'c1', score: 0.95 }, { id: 'c2', score: 0.93 }], ocrIds: [] });
    expect(r.confidence).not.toBe('high');
  });
  it('prefers the number when the picture is unsure and disagrees', () => {
    const r = decide({ matches: [{ id: 'c1', score: 0.6 }, { id: 'c2', score: 0.58 }], ocrIds: ['c9'] });
    expect(r).toEqual({ ids: ['c9', 'c1', 'c2'], confidence: 'medium', confirmed: false });
  });
  it('never claims high for a card missing from the index', () => {
    const r = decide({ matches: [{ id: 'c1', score: 0.7 }, { id: 'c2', score: 0.69 }], ocrIds: ['new-set-1'] });
    expect(r.confidence).not.toBe('high');
    expect(r.ids[0]).toBe('new-set-1');
  });
  it('offers a weak picture as low-confidence suggestions', () => {
    const r = decide({ matches: [{ id: 'c1', score: 0.6 }, { id: 'c2', score: 0.58 }], ocrIds: [] });
    expect(r).toEqual({ ids: ['c1', 'c2'], confidence: 'low', confirmed: false });
  });
  it('is low with nothing to go on', () => expect(decide({ matches: [], ocrIds: [] })).toEqual({ ids: [], confidence: 'low', confirmed: false }));
  it('keeps auto-add off until calibrated', () => {
    expect(AUTO_ADD_ENABLED).toBe(false);
    expect(DEFAULT_THRESHOLDS).toEqual({ high: 0.85, margin: 0.06 });
  });
  it('loadIndex resolves null when the index cannot be fetched', async () => {
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    expect(await loadIndex('http://x/')).toBeNull();
  });
  it('searches 20,000 cards quickly', () => {
    const r = (() => { let s = 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) % 255) - 127; })();
    const big = indexOf(20000, () => Int8Array.from({ length: 216 }, r));
    const q = big.row(1234);
    topMatches(big, q); // warm up
    const t = performance.now();
    const m = topMatches(big, q);
    const ms = performance.now() - t;
    expect(m[0].id).toBe('c1235');
    expect(ms).toBeLessThan(150);
  });
});
