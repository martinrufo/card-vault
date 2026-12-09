import { describe, it, expect } from 'vitest';
import { parseCollectorNumber, numberVariants, parseName, rankCandidates, parseSetCode, nameMatches } from '../src/lib/parse.js';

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
  it('takes the main name word, dropping stage and HP', () => {
    expect(parseName('Furret\nSTAGE 1 HP110')).toBe('Furret');
    expect(parseName('BASIC Pikachu HP 60')).toBe('Pikachu');
    expect(parseName('STAGE 2 Charizard ex HP330')).toBe('Charizard');
  });
  it('copes with real OCR noise from the name strip', () => {
    expect(parseName('TAGE 1.) F rr\n»N ¢ Furret Er')).toBe('Furret');
    expect(parseName('wamns/ (Charizard(ss')).toBe('Charizard');
    expect(parseName('Va hb : Evolves from Charmeleon Put Charizard or\ncL z2% » Charizard 120')).toBe('Charizard');
  });
  it('returns null for junk', () => {
    expect(parseName('12 / ~~ ..')).toBeNull();
  });
  it('reads three-letter names like Mew and Muk', () => {
    expect(parseName('Mew\nBASIC')).toBe('Mew');
    expect(parseName('Muk\nSTAGE 1 HP80')).toBe('Muk');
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
  it('matches a name buried in OCR noise', () => {
    const c = [mk('a-4', 'Drapion', 102), mk('base1-4', 'Charizard', 102)];
    expect(rankCandidates(c, { total: '102', name: 'Va hb Charizard or' })[0].id).toBe('base1-4');
  });
  it('matches multi-word names like "Charizard ex"', () => {
    const c = [mk('a-6', 'Toedscool', 165), mk('sv3pt5-6', 'Charizard ex', 165)];
    expect(rankCandidates(c, { total: '165', name: 'Charizard' })[0].id).toBe('sv3pt5-6');
  });
  it('keeps order when nothing matches', () => {
    const c = [mk('a-1', 'A', 1), mk('b-1', 'B', 2)];
    expect(rankCandidates(c, { total: null, name: null }).map((x) => x.id)).toEqual(['a-1', 'b-1']);
  });
});

describe('parseCollectorNumber: promos and gallery misreads', () => {
  it('reads Scarlet & Violet promos ("SVP EN 085") as the svp set', () => {
    expect(parseCollectorNumber('SVP EN 085')).toEqual({ number: '085', total: null, setId: 'svp' });
    expect(parseCollectorNumber('SVP 085')).toEqual({ number: '085', total: null, setId: 'svp' });
  });
  it('fixes a letter O misread in gallery numbers', () => {
    expect(parseCollectorNumber('TG1O/TG30')).toEqual({ number: 'TG10', total: 'TG30' });
    expect(parseCollectorNumber('GG0O/GG70')).toEqual({ number: 'GG00', total: 'GG70' });
  });
  it('applies the OCR digit fixes inside subsets and promos', () => {
    expect(parseCollectorNumber('TG1l/TG30')).toEqual({ number: 'TG11', total: 'TG30' });
    expect(parseCollectorNumber('SWSH12O')).toEqual({ number: 'SWSH120', total: null });
    expect(parseCollectorNumber('SVP EN O85')).toEqual({ number: '085', total: null, setId: 'svp' });
  });
  it('reads 30th Celebration RGB rares as the 30th set', () => {
    expect(parseCollectorNumber('R/RGB')).toEqual({ number: 'R', total: 'RGB', setId: '30th' });
    expect(parseCollectorNumber('30C EN G/RGB')).toEqual({ number: 'G', total: 'RGB', setId: '30th' });
  });
  it('prefers the main-set number on dual-numbered 30th Pikachu rares', () => {
    expect(parseCollectorNumber('023/128 01/30')).toEqual({ number: '023', total: '128' });
    expect(parseCollectorNumber('01/30 023/128')).toEqual({ number: '023', total: '128' });
  });
});

describe('parseSetCode', () => {
  it('reads the set code printed before "EN"', () => {
    expect(parseSetCode('PAL EN 123/193')).toBe('PAL');
    expect(parseSetCode('G SVI EN 025/198')).toBe('SVI');
  });
  it('reads digit-bearing codes like 30th Celebration\'s "30C"', () => {
    expect(parseSetCode('30C EN 023/128')).toBe('30C');
    expect(parseSetCode('3OC EN 023/128')).toBe('30C');
  });
  it('returns null when no code is printed', () => {
    expect(parseSetCode('136/189')).toBeNull();
    expect(parseSetCode('')).toBeNull();
  });
});

describe('rankCandidates with a set code', () => {
  it('prefers the set whose code was printed, over a matching total', () => {
    const c = [
      { id: 'sm11-1', name: 'Venusaur', set: { official: 236, code: 'UNM' } },
      { id: 'sm12-1', name: 'Venusaur', set: { official: 236, code: 'CEC' } },
    ];
    expect(rankCandidates(c, { total: '236', name: 'Venusaur', setCode: 'CEC' })[0].id).toBe('sm12-1');
  });
});

describe('nameMatches', () => {
  it('tolerates OCR noise but rejects a different card', () => {
    expect(nameMatches('Pikachv', 'Pikachu')).toBe(true);
    expect(nameMatches('Furret', 'Charizard ex')).toBe(false);
    expect(nameMatches(null, 'Pikachu')).toBe(false);
  });
});
