import { describe, it, expect, vi, beforeEach } from 'vitest';
import card136 from './fixtures/swsh3-136.json';
import setSwsh3 from './fixtures/set-swsh3.json';
import sets from './fixtures/sets.json';
import seriesTcgp from './fixtures/series-tcgp.json';
import { getCard, findByNumber, searchCards, toCardInfo, TcgdexError, _resetSetsCache } from '../src/lib/tcgdex.js';

const BASE = 'https://api.tcgdex.net/v2/en';

function mockFetch(routes) {
  return vi.fn(async (url) => {
    const path = url.replace(BASE, '');
    for (const [pattern, body] of routes) {
      if (typeof pattern === 'string' ? path === pattern : pattern.test(path)) {
        if (body instanceof Error) throw body;
        if (typeof body === 'number') return { ok: false, status: body, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => body };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
}

beforeEach(() => _resetSetsCache());

describe('toCardInfo', () => {
  it('maps the API card', () => {
    const c = toCardInfo(card136);
    expect(c).toMatchObject({
      id: 'swsh3-136',
      name: 'Furret',
      number: '136',
      rarity: 'Uncommon',
      image: 'https://assets.tcgdex.net/en/swsh/swsh3/136/high.webp',
      thumb: 'https://assets.tcgdex.net/en/swsh/swsh3/136/low.webp',
      set: { id: 'swsh3', name: 'Darkness Ablaze', official: 189 },
    });
    expect(c.variants).toEqual(['normal', 'reverse']);
    expect(typeof c.fetchedAt).toBe('string');
  });
  it('handles missing image', () => {
    expect(toCardInfo({ ...card136, image: undefined }).image).toBeNull();
  });
});

describe('getCard', () => {
  it('fetches and maps one card', async () => {
    globalThis.fetch = mockFetch([['/cards/swsh3-136', card136]]);
    const c = await getCard('swsh3-136');
    expect(c.set.official).toBe(189);
  });
  it('throws an offline TcgdexError when the network fails', async () => {
    globalThis.fetch = mockFetch([[/.*/, new TypeError('Failed to fetch')]]);
    await expect(getCard('x')).rejects.toMatchObject({ name: 'TcgdexError', offline: true });
  });
  it('throws a non-offline TcgdexError on 5xx', async () => {
    globalThis.fetch = mockFetch([[/.*/, 502]]);
    const err = await getCard('x').catch((e) => e);
    expect(err).toBeInstanceOf(TcgdexError);
    expect(err.offline).toBe(false);
    expect(err.status).toBe(502);
  });
  it('throws a non-offline TcgdexError when a 200 body is not JSON', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad body'); } }));
    const err = await getCard('x').catch((e) => e);
    expect(err).toBeInstanceOf(TcgdexError);
    expect(err.offline).toBe(false);
    expect(err.status).toBe(200);
  });
});

describe('findByNumber', () => {
  it('uses the total to pick the set, then the exact card', async () => {
    globalThis.fetch = mockFetch([
      ['/sets', sets],
      ['/sets/swsh3', setSwsh3],
      ['/sets/swsh10', { id: 'swsh10', cards: [] }],
      ['/cards/swsh3-136', card136],
    ]);
    const found = await findByNumber('136', '189');
    expect(found.map((c) => c.id)).toEqual(['swsh3-136']);
  });
  it('falls back to number search when no set matches the total', async () => {
    globalThis.fetch = mockFetch([
      ['/sets', sets],
      [/^\/cards\?localId=136/, [{ id: 'swsh3-136', localId: '136' }, { id: 'zz-1136', localId: '1136' }]],
      ['/cards/swsh3-136', card136],
    ]);
    const found = await findByNumber('136', '999');
    expect(found.map((c) => c.id)).toEqual(['swsh3-136']);
  });
  it('returns [] when nothing matches', async () => {
    globalThis.fetch = mockFetch([['/sets', sets], [/^\/cards\?/, []]]);
    expect(await findByNumber('9999', null)).toEqual([]);
  });
  it('maps a 30th Pikachu subset number to its main-set card', async () => {
    globalThis.fetch = mockFetch([
      ['/cards/30th-023', { ...card136, id: '30th-023', localId: '023', name: 'Pikachu' }],
      ['/cards/30th-052', { ...card136, id: '30th-052', localId: '052', name: 'Pikachu' }],
    ]);
    expect((await findByNumber('01', '30', 'Pikachu')).map((c) => c.id)).toEqual(['30th-023']);
    expect((await findByNumber('30', '30', 'Pikachu')).map((c) => c.id)).toEqual(['30th-052']);
  });
  it('offers the 30th Classic Collection reprint beside its original printing', async () => {
    globalThis.fetch = mockFetch([
      ['/sets', [{ id: 'base1', name: 'Base Set', cardCount: { official: 102 } }]],
      ['/sets/base1', { id: 'base1', cards: [{ id: 'base1-4', localId: '4', name: 'Charizard' }] }],
      ['/cards/base1-4', { ...card136, id: 'base1-4', localId: '4', name: 'Charizard' }],
      ['/cards/30th-c-001', { ...card136, id: '30th-c-001', localId: '001', name: 'Charizard', image: undefined }],
    ]);
    const found = await findByNumber('4', '102', 'Charizard');
    expect(found.map((c) => c.id)).toEqual(['base1-4', '30th-c-001']);
    // Ranked and labelled by its printed number, not TCGdex's invented 001/30.
    expect(found[1]).toMatchObject({ number: '4', set: { official: 102 } });
  });
});

describe('searchCards', () => {
  const img = (path) => `https://assets.tcgdex.net/en/${path}`;
  const nameRoutes = (list) => [
    [/^\/cards\?name=/, list],
    ['/sets', sets],
    ['/series/tcgp', seriesTcgp],
  ];
  it('searches by name when there is no number', async () => {
    globalThis.fetch = mockFetch(nameRoutes([{ id: 'swsh3-136', localId: '136', name: 'Furret', image: img('swsh/swsh3/136') }]));
    const res = await searchCards('furret');
    expect(res[0]).toMatchObject({ id: 'swsh3-136', name: 'Furret', thumb: img('swsh/swsh3/136/low.webp'), set: { id: 'swsh3', name: 'Darkness Ablaze' } });
  });
  it('returns every match, newest set first, without Pocket or image-less cards', async () => {
    const list = [
      { id: 'base1-4', localId: '4', name: 'Charizard', image: img('base/base1/4') },
      { id: 'A2b-010', localId: '010', name: 'Charizard ex', image: img('tcgp/A2b/010') },
      { id: '30th-c-001', localId: '001', name: 'Charizard' },
      { id: 'sv03.5-006', localId: '006', name: 'Charizard ex', image: img('sv/sv03.5/006') },
      { id: 'swsh3-20', localId: '20', name: 'Charizard VMAX', image: img('swsh/swsh3/20') },
      ...Array.from({ length: 60 }, (_, i) => ({ id: `base1-${100 + i}`, localId: String(100 + i), name: 'Charizard', image: img('base/base1/x') })),
    ];
    globalThis.fetch = mockFetch(nameRoutes(list));
    const res = await searchCards('charizard');
    expect(res).toHaveLength(63);
    expect(res.slice(0, 3).map((c) => c.id)).toEqual(['sv03.5-006', 'swsh3-20', 'base1-4']);
    expect(res.some((c) => c.id === 'A2b-010' || c.id === '30th-c-001')).toBe(false);
    expect(res[0].set.name).toBe('151');
  });
  it('does not ask the API to cut results short', async () => {
    const f = mockFetch(nameRoutes([]));
    globalThis.fetch = f;
    await searchCards('pikachu');
    const url = f.mock.calls.map((c) => c[0]).find((u) => u.includes('/cards?name='));
    expect(url).not.toMatch(/itemsPerPage/);
  });
  it('uses the number when the query has one', async () => {
    globalThis.fetch = mockFetch([
      ['/sets', sets],
      ['/sets/swsh3', setSwsh3],
      ['/sets/swsh10', { id: 'swsh10', cards: [] }],
      ['/cards/swsh3-136', card136],
    ]);
    const res = await searchCards('furret 136/189');
    expect(res[0].id).toBe('swsh3-136');
  });
  it('treats a bare number next to a name as the card number', async () => {
    const f = mockFetch([
      [/^\/cards\?localId=136&name=furret$/, [{ id: 'swsh3-136', localId: '136' }]],
      [/^\/cards\?localId=/, []],
      ['/cards/swsh3-136', card136],
    ]);
    globalThis.fetch = f;
    const res = await searchCards('furret 136');
    expect(res.map((c) => c.id)).toEqual(['swsh3-136']);
  });
  it('says how many matched when a bare number hits more cards than it shows', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}-25`, localId: '25' }));
    globalThis.fetch = mockFetch([
      [/^\/cards\?localId=25$/, many],
      [/^\/cards\?localId=/, []],
      [/^\/cards\/s\d+-25$/, card136],
    ]);
    const res = await searchCards('25');
    expect(res.length).toBe(10);
    expect(res.matched).toBe(12);
  });
  it('looks Scarlet & Violet promos up in the svp set', async () => {
    globalThis.fetch = mockFetch([
      ['/sets/svp', { id: 'svp', cards: [{ id: 'svp-085', localId: '085' }, { id: 'svp-086', localId: '086' }] }],
      ['/cards/svp-085', { ...card136, id: 'svp-085', localId: '085' }],
    ]);
    expect((await searchCards('SVP 085')).map((c) => c.id)).toEqual(['svp-085']);
    expect((await findByNumber('085', null, null, 'svp')).map((c) => c.id)).toEqual(['svp-085']);
  });
  it('treats a bare number alone as the card number', async () => {
    globalThis.fetch = mockFetch([
      [/^\/cards\?localId=136$/, [{ id: 'swsh3-136', localId: '136' }]],
      [/^\/cards\?localId=/, []],
      ['/cards/swsh3-136', card136],
    ]);
    expect((await searchCards('136')).map((c) => c.id)).toEqual(['swsh3-136']);
  });
});
