import { describe, it, expect } from 'vitest';
import { gradingVerdict } from '../src/lib/verdict.js';

describe('gradingVerdict', () => {
  const fee = 25;
  it('says no when centering caps below 9', () => {
    expect(gradingVerdict({ raw: 400, ceiling: 8, psa10Price: 2000, fee })).toEqual({
      worth: false,
      text: 'Centering caps this at PSA 8. Probably not worth grading.',
    });
  });
  it('shows the gain when a 10 is possible and pays', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 10, psa10Price: 200, fee })).toEqual({
      worth: true,
      text: 'Could gain ~$135 if it gets a 10.',
    });
  });
  it('says no when a 10 sells for less than raw plus fee', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 10, psa10Price: 60, fee })).toEqual({
      worth: false,
      text: 'A 10 sells for less than raw + fee.',
    });
  });
  it('treats an unpriced raw card as $0 for the gain', () => {
    expect(gradingVerdict({ raw: null, ceiling: 10, psa10Price: 30, fee }).text).toBe('Could gain ~$5 if it gets a 10.');
  });
  it('ignores the PSA 10 price when centering caps at 9', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 9, psa10Price: 200, fee })).toEqual({
      worth: false,
      text: "Centering caps this at PSA 9, so the PSA 10 price doesn't apply.",
    });
  });
  it('without a graded price, flags raw values below the fee', () => {
    expect(gradingVerdict({ raw: 4, ceiling: 10, psa10Price: null, fee })).toEqual({
      worth: false,
      text: 'Raw value is below the $25 grading fee. Check graded prices first.',
    });
  });
  it('otherwise asks for graded prices', () => {
    expect(gradingVerdict({ raw: 80, ceiling: 10, psa10Price: null, fee })).toEqual({
      worth: null,
      text: 'Check graded prices to decide.',
    });
  });
});
