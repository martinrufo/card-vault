import { describe, it, expect } from 'vitest';
import { centeringRatios, psaCeiling, applyWear } from '../src/lib/centering.js';

const outer = { left: 0, right: 100, top: 0, bottom: 140 };

describe('centeringRatios', () => {
  it('is 50/50 for even borders', () => {
    expect(centeringRatios(outer, { left: 5, right: 95, top: 8, bottom: 132 })).toEqual({ lr: [50, 50], tb: [50, 50] });
  });
  it('splits uneven borders as left/right and top/bottom', () => {
    expect(centeringRatios(outer, { left: 4, right: 94, top: 6, bottom: 132 })).toEqual({ lr: [40, 60], tb: [42.9, 57.1] });
  });
  it('works when edges were dragged past each other', () => {
    const r = centeringRatios({ left: 100, right: 0, top: 0, bottom: 140 }, { left: 94, right: 4, top: 8, bottom: 132 });
    expect(r.lr).toEqual([40, 60]);
  });
  it('keeps a decimal so 55.4/44.6 is not rounded into a PSA 10', () => {
    const r = centeringRatios({ left: 0, right: 1000, top: 0, bottom: 140 }, { left: 554, right: 554 + 0, top: 8, bottom: 132 });
    expect(r.lr).toEqual([55.4, 44.6]);
    expect(psaCeiling(r)).toBe(9);
  });
  it('returns null when a border has no width', () => {
    expect(centeringRatios(outer, { left: 0, right: 100, top: 0, bottom: 140 })).toBeNull();
  });
});

describe('psaCeiling', () => {
  const r = (lr, tb = [50, 50]) => ({ lr, tb });
  it('maps the worst front axis to the PSA thresholds', () => {
    expect(psaCeiling(r([55, 45]))).toBe(10);
    expect(psaCeiling(r([45, 55]))).toBe(10);
    expect(psaCeiling(r([56, 44]))).toBe(9);
    expect(psaCeiling(r([50, 50], [39, 61]))).toBe(8);
    expect(psaCeiling(r([70, 30]))).toBe(7);
    expect(psaCeiling(r([72, 28]))).toBe(6);
    expect(psaCeiling(r([84, 16]))).toBe(5);
    expect(psaCeiling(r([88, 12]))).toBe(3);
    expect(psaCeiling(r([91, 9]))).toBe(2);
  });
  it('takes the back into account', () => {
    expect(psaCeiling(r([50, 50]), r([75, 25]))).toBe(10);
    expect(psaCeiling(r([50, 50]), r([80, 20]))).toBe(9);
    expect(psaCeiling(r([50, 50]), r([90, 10]))).toBe(9);
    // Every PSA grade from 2 up needs 90/10 or better on the back.
    expect(psaCeiling(r([50, 50]), r([95, 5]))).toBe(1);
    expect(psaCeiling(r([72, 28]), r([80, 20]))).toBe(6);
  });
});

describe('applyWear', () => {
  it('lowers the ceiling for wear, never below 1', () => {
    expect(applyWear(10, 'clean')).toBe(10);
    expect(applyWear(10, 'minor')).toBe(9);
    expect(applyWear(9, 'visible')).toBe(7);
    expect(applyWear(1, 'visible')).toBe(1);
  });
});
