// The card fingerprint index: a small JSON of ids plus a flat binary of fingerprints,
// one 216-byte row per id, in the same order. Built weekly by scripts/build-card-index.mjs.
import { FP } from './fingerprint.js';

/** FNV-1a over the fingerprint bytes: ties a .bin to the .json of the same build. */
function checksum(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** @param {Array<{id: string, fp: Int8Array}>} entries */
export function packIndex(entries) {
  const dims = FP.dims;
  const bin = new Uint8Array(entries.length * dims);
  entries.forEach((e, i) => {
    if (e.fp.length !== dims) throw new Error(`Fingerprint for ${e.id} has ${e.fp.length} values, expected ${dims}`);
    bin.set(new Uint8Array(e.fp.buffer, e.fp.byteOffset, dims), i * dims);
  });
  return { json: { version: 1, dims, built: new Date().toISOString(), sum: checksum(bin), ids: entries.map((e) => e.id) }, bin };
}

/** @returns {{ids: string[], dims: number, size: number, row: (i: number) => Int8Array}} */
export function unpackIndex(json, buffer) {
  const { ids, dims } = json || {};
  if (!Array.isArray(ids) || !Number.isInteger(dims) || dims <= 0) throw new Error('Card index is malformed');
  if (buffer.byteLength !== ids.length * dims)
    throw new Error(`Card index size mismatch: ${buffer.byteLength} bytes for ${ids.length} cards`);
  // The two files are cached separately; a json and bin from different weeks would pair the wrong art with ids.
  if (json.sum && checksum(new Uint8Array(buffer)) !== json.sum) throw new Error('Card index files are from a different build');
  const all = new Int8Array(buffer);
  return { ids, dims, size: ids.length, row: (i) => all.subarray(i * dims, (i + 1) * dims) };
}
