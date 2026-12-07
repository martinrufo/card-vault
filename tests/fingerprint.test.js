import { describe, it, expect } from 'vitest';
import { fingerprint, similarity, FP } from '../src/lib/fingerprint.js';

import { img, fp, transform, scaled } from './helpers/synth.js';

const library = new Map();
const libFp = (seed) => {
  if (!library.has(seed)) library.set(seed, fp(img(seed)));
  return library.get(seed);
};

/** 1-based position of the true card when n cards are sorted by similarity to the query. */
function rankOf(query, trueSeed, n) {
  const scores = [];
  for (let s = 1; s <= n; s++) scores.push([s, similarity(query, libFp(s))]);
  scores.sort((a, b) => b[1] - a[1]);
  return scores.findIndex(([s]) => s === trueSeed) + 1;
}

describe('fingerprint', () => {
  it('gives a 216-value fingerprint', () => {
    expect(fingerprint(...img(1)).length).toBe(216);
    expect(FP.dims).toBe(216);
  });
  it('is 1 for identical images', () => expect(similarity(fp(img(1)), fp(img(1)))).toBeCloseTo(1, 6));
  it('is never above 1', () => {
    for (let s = 2; s < 8; s++) expect(similarity(fp(img(1)), fp(img(s)))).toBeLessThanOrEqual(1);
  });
  it('survives lighting changes', () => {
    expect(rankOf(fp(transform(img(7), { gain: 0.7, offset: 20, tint: [8, 0, -8] })), 7, 50)).toBe(1);
  });
  it('survives a small shift and blur', () => {
    expect(rankOf(fp(transform(img(9), { shiftX: 0.02, shiftY: 0.02, blur: 1 })), 9, 50)).toBe(1);
  });
  it('works at a different source size', () => {
    expect(similarity(fp(scaled(img(3), 600, 838)), fp(img(3)))).toBeGreaterThan(0.9);
  });
});
