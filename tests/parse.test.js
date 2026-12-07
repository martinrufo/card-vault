import { describe, it, expect } from 'vitest';
import { parseCollectorNumber, numberVariants, parseName, rankCandidates } from '../src/lib/parse.js';

describe('parseCollectorNumber', () => {
  it('reads a plain number', () => {
    expect(parseCollectorNumber('136/189')).toEqual({ number: '136', total: '189' });
  });
  it('fixes common OCR digit mistakes and spaces', () => {
    expect(parseCollectorNumber('l36 / 189')).toEqual({ number: '136', total: '189' });
    expect(parseCollectorNumber('O25/l98')).toEqual({ number: '025', total: '198' });
    expect(parseCollectorNumber('S8/1O2')).toEqual({ number: '58', total: '102' });
  });
  it('reads promo codes without a total', () => {
    expect(parseCollectorNumber('SWSH123')).toEqual({ number: 'SWSH123', total: null });
    expect(parseCollectorNumber('SV045')).toEqual({ number: 'SV045', total: null });
  });
  it('reads gallery subsets', () => {
    expect(parseCollectorNumber('TG12/TG30')).toEqual({ number: 'TG12', total: 'TG30' });
    expect(parseCollectorNumber('GG05/GG70')).toEqual({ number: 'GG05', total: 'GG70' });
    expect(parseCollectorNumber('RC5/RC32')).toEqual({ number: 'RC5', total: 'RC32' });
  });
  it('ignores other numbers like HP', () => {
    expect(parseCollectorNumber('HP 110\nFeelin Fine 90\n136/189 U')).toEqual({ number: '136', total: '189' });
  });
  it('returns null when nothing looks like a number', () => {
    expect(parseCollectorNumber('hello')).toBeNull();
    expect(parseCollectorNumber('')).toBeNull();
  });
});

describe('numberVariants', () => {
  it('tries padded and unpadded forms', () => {
    expect(numberVariants('025')).toEqual(['025', '25']);
    expect(numberVariants('4')).toEqual(['4', '004']);
    expect(numberVariants('136')).toEqual(['136']);
  });
  it('keeps letter codes as is', () => {
    expect(numberVariants('TG12')).toEqual(['TG12']);
  });
});

describe('parseName', () => {
  it('takes the first wordy line, dropping stage and HP', () => {
    expect(parseName('Furret\nSTAGE 1 HP110')).toBe('Furret');
    expect(parseName('BASIC Pikachu HP 60')).toBe('Pikachu');
    expect(parseName('STAGE 2 Charizard ex HP330')).toBe('Charizard ex');
  });
  it('returns null for junk', () => {
    expect(parseName('12 / ~~ ..')).toBeNull();
  });
});

describe('rankCandidates', () => {
  const mk = (id, name, official) => ({ id, name, set: { id: id.split('-')[0], name: 's', official } });
  it('prefers the set whose card count matches the total', () => {
    const c = [mk('a-136', 'Furret', 201), mk('swsh3-136', 'Furret', 189), mk('b-136', 'Zubat', 150)];
    expect(rankCandidates(c, { total: '189', name: null })[0].id).toBe('swsh3-136');
  });
  it('uses the name when totals do not decide', () => {
    const c = [mk('a-25', 'Zubat', 100), mk('b-25', 'Pikachu', 102)];
    expect(rankCandidates(c, { total: null, name: 'Pikachv' })[0].id).toBe('b-25');
  });
  it('keeps order when nothing matches', () => {
    const c = [mk('a-1', 'A', 1), mk('b-1', 'B', 2)];
    expect(rankCandidates(c, { total: null, name: null }).map((x) => x.id)).toEqual(['a-1', 'b-1']);
  });
});
