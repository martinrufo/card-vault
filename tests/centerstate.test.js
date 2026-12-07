import { describe, it, expect } from 'vitest';
import { requiredLines, isReady, measurement } from '../src/lib/centerstate.js';

const side = (straightened, confirmed, inner = { left: 5, right: 95, top: 8, bottom: 132 }) => ({
  straightened,
  confirmed: new Set(confirmed),
  outer: { left: 0, right: 100, top: 0, bottom: 140 },
  inner,
});

const ALL8 = [0, 1, 2, 3, 4, 5, 6, 7];

describe('requiredLines', () => {
  it('needs all 8 lines even when the card was straightened (a few pixels decide PSA 10)', () => {
    expect(requiredLines(side(true, []))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('needs all 8 lines when the card edges are guesses', () => {
    expect(requiredLines(side(false, []))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('isReady', () => {
  it('is true only when every required line was checked', () => {
    expect(isReady(side(true, [1, 2, 5, 6]))).toBe(false);
    expect(isReady(side(true, [0, 1, 2, 3, 4, 5, 6, 7]))).toBe(true);
    expect(isReady(side(false, [1, 2, 5, 6]))).toBe(false);
    expect(isReady(side(false, [0, 1, 2, 3, 4, 5, 6, 7]))).toBe(true);
    expect(isReady(null)).toBe(false);
  });
});

describe('measurement', () => {
  it('ignores an unchecked back when saving the grade', () => {
    const front = side(true, ALL8);
    const badBack = side(true, [], { left: 2, right: 92, top: 8, bottom: 132 }); // 20/80 guess
    const m = measurement({ front, back: badBack });
    expect(m.back).toBeUndefined();
    expect(m.ceiling).toBe(10);
  });
  it('includes a checked back', () => {
    const front = side(true, ALL8);
    const back = side(true, ALL8, { left: 2, right: 92, top: 8, bottom: 132 });
    const m = measurement({ front, back });
    expect(m.back.lr).toEqual([20, 80]);
    expect(m.ceiling).toBe(9);
  });
  it('is null until the front is checked', () => {
    expect(measurement({ front: side(true, [1, 2]), back: null })).toBeNull();
  });
});
