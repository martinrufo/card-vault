import { describe, it, expect } from 'vitest';
import { packIndex, unpackIndex } from '../src/lib/cardindex.js';

const row = (k) => Int8Array.from({ length: 216 }, (_, i) => ((i * 7 + k * 13) % 255) - 127);

describe('card index', () => {
  it('round-trips ids and rows', () => {
    const entries = [{ id: 'sv03.5-006', fp: row(1) }, { id: 'base1-4', fp: row(2) }, { id: 'svp-085', fp: row(3) }];
    const { json, bin } = packIndex(entries);
    expect(json.version).toBe(1);
    expect(json.dims).toBe(216);
    expect(typeof json.built).toBe('string');
    const idx = unpackIndex(JSON.parse(JSON.stringify(json)), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    expect(idx.ids).toEqual(['sv03.5-006', 'base1-4', 'svp-085']);
    expect(idx.size).toBe(3);
    expect(idx.dims).toBe(216);
    for (let i = 0; i < 3; i++) expect(Array.from(idx.row(i))).toEqual(Array.from(entries[i].fp));
  });
  it('rejects a buffer of the wrong length', () => {
    const { json } = packIndex([{ id: 'a', fp: row(1) }, { id: 'b', fp: row(2) }]);
    expect(() => unpackIndex(json, new ArrayBuffer(216))).toThrow(Error);
  });
});

describe('card index consistency', () => {
  it('rejects a bin from a different build with the same card count', () => {
    const a = packIndex([{ id: 'a', fp: row(1) }, { id: 'b', fp: row(2) }]);
    const b = packIndex([{ id: 'a', fp: row(5) }, { id: 'b', fp: row(6) }]);
    expect(typeof a.json.sum).toBe('string');
    expect(() => unpackIndex(a.json, b.bin.buffer)).toThrow(/different build/);
  });
  it('still reads an index written before checksums', () => {
    const { json, bin } = packIndex([{ id: 'a', fp: row(1) }]);
    delete json.sum;
    expect(unpackIndex(json, bin.buffer).size).toBe(1);
  });
});
