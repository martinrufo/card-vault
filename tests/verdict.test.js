import { describe, it, expect } from 'vitest';
import { gradingVerdict } from '../src/lib/verdict.js';

describe('gradingVerdict', () => {
  const fee = 25;
  it('asks for a centering measurement instead of assuming a 10', () => {
    expect(gradingVerdict({ raw: 100, ceiling: null, psa10Price: 500, fee })).toEqual({
      worth: null,
      text: 'Measure centering first to see whether grading pays.',
    });
  });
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
  it('does not treat an unpriced raw card as $0', () => {
    expect(gradingVerdict({ raw: null, ceiling: 10, psa10Price: 30, fee })).toEqual({
      worth: null,
      text: 'A 10 sells for ~$30, but the raw price is unknown. Check what the raw card sells for first.',
    });
  });
  it('mentions the PSA 9 outcome alongside a 10', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 10, psa10Price: 200, psa9Price: 70, fee }).text).toBe('Could gain ~$135 if it gets a 10 (~$5.00 at a 9).');
  });
  it('shows cents and does not call a sub-dollar gain worth grading', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 10, psa10Price: 65.4, fee })).toEqual({
      worth: false,
      text: 'Only ~$0.40 over raw + fee if it gets a 10. Probably not worth grading.',
    });
  });
  it('shows cents for a small gain above a dollar', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 10, psa10Price: 67.5, fee }).text).toBe('Could gain ~$2.50 if it gets a 10.');
  });
  it('uses the PSA 9 price when centering caps at 9', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 9, psa10Price: 200, psa9Price: 120, fee })).toEqual({
      worth: true,
      text: 'Centering caps this at PSA 9. Could gain ~$55 at a 9.',
    });
    expect(gradingVerdict({ raw: 40, ceiling: 9, psa9Price: 50, fee }).worth).toBe(false);
  });
  it('asks for a PSA 9 price when centering caps at 9', () => {
    expect(gradingVerdict({ raw: 40, ceiling: 9, psa10Price: 200, fee })).toEqual({
      worth: null,
      text: "Centering caps this at PSA 9, so the PSA 10 price doesn't apply. Add a PSA 9 price.",
    });
  });
  it('without a graded price, flags raw values below the fee', () => {
    expect(gradingVerdict({ raw: 4, ceiling: 10, psa10Price: null, fee })).toEqual({
      worth: false,
      text: 'Raw value is below the $25 grading fee. Check graded prices first.',
    });
  });
  it('says when there is no raw price at all', () => {
    expect(gradingVerdict({ raw: null, ceiling: 10, psa10Price: null, fee }).text).toBe('No raw price for this card. Check graded and raw prices to decide.');
  });
  it('otherwise asks for graded prices', () => {
    expect(gradingVerdict({ raw: 80, ceiling: 10, psa10Price: null, fee })).toEqual({
      worth: null,
      text: 'Check graded prices to decide.',
    });
  });
});
