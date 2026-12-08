// Same-origin price files built by the daily Prices job (see scripts/build-prices.mjs).
import { shardOf, seriesKey } from './history.js';

const DEFAULT_BASE = import.meta.env?.BASE_URL ?? '/';
let sealedMemo = null;
let sealedTried = false; // a 404 is a real answer, not a transient failure: remember it
const shardMemo = new Map();

/** Test-only: forget loaded files. */
export function _reset() {
  sealedMemo = null;
  sealedTried = false;
  shardMemo.clear();
}

/** The sealed catalog {updated, items}, or null when the site has none yet. Throws {offline: true} offline. */
export async function loadSealed(base = DEFAULT_BASE, fetchFn = fetch) {
  if (sealedTried) return sealedMemo;
  let res;
  try {
    res = await fetchFn(`${base}data/sealed.json`);
  } catch {
    throw Object.assign(new Error('Offline'), { offline: true });
  }
  if (res.status === 404) {
    sealedTried = true;
    return null;
  }
  if (!res.ok) throw new Error(`Sealed catalog: ${res.status}`);
  sealedMemo = await res.json();
  sealedTried = true;
  return sealedMemo;
}

/** Items whose name + set hold every word of q; names starting with the first word first, then by price. */
export function searchSealed(catalog, q, limit = 60) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!catalog || !words.length) return [];
  const hits = catalog.items.filter((it) => {
    const text = `${it.name} ${it.set}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const starts = (it) => (it.name.toLowerCase().startsWith(words[0]) ? 0 : 1);
  hits.sort((a, b) => starts(a) - starts(b) || (b.cents ?? -1) - (a.cents ?? -1));
  return hits.slice(0, limit);
}

/** The catalog's date as a time (tcgcsv updates about 20:00 UTC), so it shows as that day everywhere. */
export const catalogTime = (catalog) => (catalog?.updated ? `${catalog.updated}T20:00:00Z` : null);

// Built once per catalog object; the catalog is replaced, never mutated in place.
const sealedIndex = new WeakMap();
export function sealedById(catalog, id) {
  if (!catalog?.items) return null;
  let byId = sealedIndex.get(catalog);
  if (!byId) {
    byId = new Map(catalog.items.map((it) => [it.id, it]));
    sealedIndex.set(catalog, byId);
  }
  return byId.get(Number(id)) ?? null;
}

/** The history shard holding productId, or null when missing or offline. */
export async function loadHistory(productId, base = DEFAULT_BASE, fetchFn = fetch) {
  if (productId == null) return null;
  const shard = shardOf(productId);
  if (shardMemo.has(shard)) return shardMemo.get(shard);
  try {
    const res = await fetchFn(`${base}data/prices/${shard}.json`);
    if (res.status === 404) {
      shardMemo.set(shard, null); // the shard is really absent; search/chart retries shouldn't re-fetch it
      return null;
    }
    if (!res.ok) return null;
    const hist = await res.json();
    shardMemo.set(shard, hist);
    return hist;
  } catch {
    return null;
  }
}

/** One product version's points: {dates, cents}, both empty when unknown. */
export function seriesFor(hist, productId, variant) {
  const cents = productId == null ? null : hist?.series?.[seriesKey(productId, variant)];
  return cents ? { dates: hist.dates, cents } : { dates: [], cents: [] };
}
