import { describe, it, expect } from 'vitest';
import { correlation, reorderByLook } from '../src/lib/imagematch.js';

describe('correlation', () => {
  it('is 1 for identical signatures and ignores brightness shifts', () => {
    const a = Float32Array.from([1, 5, 3, 9, 2]);
    const b = Float32Array.from([11, 15, 13, 19, 12]);
    expect(correlation(a, a)).toBeCloseTo(1);
    expect(correlation(a, b)).toBeCloseTo(1);
  });
  it('is low for unrelated signatures and handles flat input', () => {
    expect(correlation(Float32Array.from([1, 2, 3, 4]), Float32Array.from([4, 3, 2, 1]))).toBeCloseTo(-1);
    expect(correlation(Float32Array.from([2, 2, 2]), Float32Array.from([1, 2, 3]))).toBe(0);
  });
});

describe('reorderByLook', () => {
  const c = (id) => ({ id });
  it('moves the best-looking match first when the text ranking tied', () => {
    const cands = [c('sm11-1'), c('sm12-1')];
    const looks = new Map([['sm11-1', 0.31], ['sm12-1', 0.88]]);
    expect(reorderByLook(cands, looks).map((x) => x.id)).toEqual(['sm12-1', 'sm11-1']);
  });
  it('keeps the order when looks are close', () => {
    const cands = [c('a'), c('b')];
    expect(reorderByLook(cands, new Map([['a', 0.7], ['b', 0.75]])).map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('leaves candidates with no look score in place after scored ones', () => {
    const cands = [c('a'), c('b'), c('x')];
    const out = reorderByLook(cands, new Map([['a', 0.2], ['b', 0.9]]));
    expect(out.map((x) => x.id)).toEqual(['b', 'a', 'x']);
  });
});
