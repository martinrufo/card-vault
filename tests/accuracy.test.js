import { describe, it, expect } from 'vitest';
import { suggestThresholds } from '../src/views/accuracy.js';

const row = (id, expected, score, margin) => ({ picture: { id, score, margin }, expected });

describe('suggestThresholds', () => {
  it('falls back to the starting threshold when there are no picture results', () => {
    expect(suggestThresholds([])).toEqual({ high: 0.7, margin: 0, covered: 0 });
    expect(suggestThresholds([{ expected: 'a' }])).toEqual({ high: 0.7, margin: 0, covered: 0 });
  });

  it('raises the margin past a wrong high-score picture', () => {
    const rows = [row('a', 'a', 0.92, 0.1), row('wrong', 'b', 0.95, 0.02)];
    expect(suggestThresholds(rows)).toEqual({ high: 0.7, margin: 0.03, covered: 1 });
  });

  it('raises high past a wrong picture whose margin is large', () => {
    const rows = [row('a', 'a', 0.95, 0.5), row('wrong', 'b', 0.9, 0.5)];
    expect(suggestThresholds(rows)).toEqual({ high: 0.9, margin: 0, covered: 1 });
  });

  it('ignores pictures that never clear the starting high', () => {
    const rows = [row('a', 'a', 0.5, 0.5), row('b', 'b', 0.92, 0.12)];
    expect(suggestThresholds(rows)).toEqual({ high: 0.7, margin: 0, covered: 1 });
  });
});
