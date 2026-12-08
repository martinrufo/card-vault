// Graded prices: the owner's own entries first, PokeInvest's sold medians when there are none.
import { getPiPrices, gradeOf, piCachedAt, TTL_DAYS } from './pokeinvest.js';
import { itemKey } from './totals.js';

/** TCGplayer product id of one version of a TCGdex card, or null. */
export function productIdFor(card, variant) {
  const id = card?.pricing?.tcgplayer?.[variant]?.productId;
  return typeof id === 'number' ? id : null;
}

/** What to ask PokeInvest for: a match the owner picked once, else the product id. */
export function piRefFor(card, variant, piMatch = {}) {
  return piMatch?.[card?.id] ?? productIdFor(card, variant);
}

/** A graded chip's value. Never invents one: no entry and no sales means no price. */
export function chipValue({ own, pi }) {
  if (typeof own === 'number') return { usd: own, source: 'yours' };
  if (pi && typeof pi.medianUsd === 'number') return { usd: pi.medianUsd, source: 'PokeInvest', sales: pi.sales, date: pi.newestDate };
  return { usd: null, source: null };
}


const NONE = { usd: null, source: null, asOf: null };

/** A graded Vault entry's price per copy: the owner's value, else PokeInvest's for that grade. Never the raw price. */
export function gradedEntryPrice(item, pi) {
  if (typeof item.myValue === 'number') return { usd: item.myValue, source: 'yours', asOf: null };
  const g = gradeOf(pi?.data, item.grade?.company, item.grade?.grade);
  return g ? { usd: g.medianUsd, source: 'PokeInvest', asOf: g.newestDate ?? pi.fetchedAt ?? null } : NONE;
}

/**
 * PokeInvest results for the graded entries, keyed by itemKey. Fresh cache entries cost nothing;
 * stale or missing ones are refreshed oldest first, at most `max` per call (and getPiPrices stops itself near the cap).
 */
export async function refreshGraded(items, { cardFor, now = new Date(), max = 10, piMatch = {}, getPi = getPiPrices, cachedAt = piCachedAt, concurrency = 4 } = {}) {
  const out = new Map();
  const jobs = [];
  for (const it of items) {
    if (!it.grade) continue;
    const ref = piRefFor(cardFor(it.cardId) ?? { id: it.cardId }, it.variant, piMatch);
    if (ref == null) continue;
    const at = await cachedAt(ref, now);
    const age = at ? now.getTime() - Date.parse(at) : Infinity;
    jobs.push({ it, ref, age, fresh: age < TTL_DAYS * 24 * 3600 * 1000 });
  }
  const stale = jobs.filter((j) => !j.fresh).sort((a, b) => b.age - a.age).slice(0, max);
  const queue = [...jobs.filter((x) => x.fresh), ...stale];
  // A small pool keeps a slow connection from serialising ten round trips.
  let i = 0;
  const worker = async () => {
    while (i < queue.length) {
      const j = queue[i++];
      out.set(itemKey(j.it), await getPi(j.ref, { auto: true, now }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return out;
}
