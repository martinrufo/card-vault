import { describe, it, expect } from 'vitest';
import { parseSlabLabel } from '../src/lib/slab.js';

describe('parseSlabLabel', () => {
  it('reads a PSA label', () => {
    expect(parseSlabLabel('2023 POKEMON SV 151 #006\nCHARIZARD EX\nDOUBLE RARE GEM MT 10\n83749201')).toEqual(
      { company: 'PSA', grade: 10, number: '006', name: 'CHARIZARD EX', cert: '83749201' });
  });
  it('reads half grades from CGC', () => {
    const r = parseSlabLabel('CGC 9.5 MINT+ Pikachu 2016 Evolutions 35/108 4123456789');
    expect(r.grade).toBe(9.5);
    expect(r.company).toBe('CGC');
    expect(r.number).toBe('35');
    expect(r.cert).toBe('4123456789');
  });
  it('treats Beckett as BGS', () => expect(parseSlabLabel('BECKETT 9.5 GEM MINT').company).toBe('BGS'));
  it('reads a PSA grade word before the grade', () => {
    const r = parseSlabLabel('NM-MT 8 POKEMON BASE SET #4 CHARIZARD-HOLO');
    expect(r.grade).toBe(8);
    expect(r.company).toBe('PSA');
    expect(r.number).toBe('4');
  });
  it('ignores grades outside 1–10', () => expect(parseSlabLabel('GEM MT 15').grade).toBeNull());
  it('gives nulls for unreadable text', () =>
    expect(parseSlabLabel('blurry nothing')).toEqual({ company: null, grade: null, number: null, name: null, cert: null }));
});
