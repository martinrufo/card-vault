#!/usr/bin/env node
// Builds the card fingerprint index (data/card-index.json + .bin) from TCGdex artwork.
//   node scripts/build-card-index.mjs --out <dir> [--previous <dir>] [--limit N]
// Fingerprints already in --previous are reused, so weekly runs only fetch new cards.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { fingerprint, FP } from '../src/lib/fingerprint.js';
import { packIndex, unpackIndex } from '../src/lib/cardindex.js';

const API = 'https://api.tcgdex.net/v2/en';
const CONCURRENCY = 8;
const RETRIES = 4; // first try + 3 retries

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--out' || k === '--previous') out[k.slice(2)] = argv[++i];
    else if (k === '--limit') out.limit = Number(argv[++i]);
    else throw new Error(`Unknown argument ${k}`);
  }
  if (!out.out) throw new Error('Usage: build-card-index.mjs --out <dir> [--previous <dir>] [--limit N]');
  return out;
}

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (e) {
      if (attempt >= RETRIES) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function getBytes(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null; // listed image that isn't actually hosted
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= RETRIES) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function loadPrevious(dir) {
  const map = new Map();
  if (!dir) return map;
  try {
    const json = JSON.parse(await readFile(join(dir, 'card-index.json'), 'utf8'));
    const bin = await readFile(join(dir, 'card-index.bin'));
    if (json.dims !== FP.dims) return map; // fingerprint format changed: rebuild everything
    const idx = unpackIndex(json, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    idx.ids.forEach((id, i) => map.set(id, Int8Array.from(idx.row(i))));
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`Ignoring previous index: ${e.message}`);
  }
  return map;
}

const setOf = (id) => id.slice(0, id.lastIndexOf('-'));

async function main() {
  const opts = args(process.argv.slice(2));
  const [cards, pocket] = await Promise.all([getJson(`${API}/cards`), getJson(`${API}/series/tcgp`)]);
  const pocketSets = new Set((pocket.sets || []).map((s) => s.id));
  let list = cards.filter((c) => c.image && !pocketSets.has(setOf(c.id)));

  // A set with no artwork in TCGdex (e.g. 30th Classic Collection) is silently absent
  // from the index, so its cards match their original printings instead. Say so in the
  // build log rather than letting the gap go unnoticed week after week.
  const bySet = new Map();
  for (const c of cards) {
    if (pocketSets.has(setOf(c.id))) continue;
    const s = bySet.get(setOf(c.id)) || { total: 0, imaged: 0 };
    s.total++; if (c.image) s.imaged++;
    bySet.set(setOf(c.id), s);
  }
  for (const [setId, s] of bySet) {
    if (s.imaged === 0 && s.total >= 5) console.warn(`No artwork in TCGdex for set ${setId} (${s.total} cards); absent from the index`);
  }
  if (opts.limit) list = list.slice(0, opts.limit);

  const previous = await loadPrevious(opts.previous);
  const fps = new Map();
  const todo = [];
  for (const c of list) (previous.has(c.id) ? fps.set(c.id, previous.get(c.id)) : todo.push(c));
  console.log(`${list.length} cards: ${list.length - todo.length} reused, ${todo.length} to fetch`);

  let done = 0, failed = 0, next = 0;
  async function worker() {
    while (next < todo.length) {
      const c = todo[next++];
      try {
        const bytes = await getBytes(`${c.image}/low.webp`);
        if (!bytes) { failed++; console.warn(`skip ${c.id}: image not hosted (404)`); continue; }
        const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        fps.set(c.id, fingerprint(data, info.width, info.height));
      } catch (e) {
        failed++;
        console.warn(`skip ${c.id}: ${e.message}`);
      }
      if (++done % 500 === 0) console.log(`  ${done}/${todo.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // Keep TCGdex's order so the file diff stays small week to week.
  const entries = list.filter((c) => fps.has(c.id)).map((c) => ({ id: c.id, fp: fps.get(c.id) }));
  const { json, bin } = packIndex(entries);
  await mkdir(opts.out, { recursive: true });
  await writeFile(join(opts.out, 'card-index.json'), JSON.stringify(json));
  await writeFile(join(opts.out, 'card-index.bin'), bin);
  console.log(`Wrote ${entries.length} fingerprints (${bin.length} bytes), ${failed} skipped`);
  if (entries.length === 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
