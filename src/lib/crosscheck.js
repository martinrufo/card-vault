// Cross-check TCGplayer's price against two independent references:
// PokeInvest's ungraded sold median and Cardmarket's trend (EUR, converted at the ECB rate).
import { getSettings, setSettings } from './store.js';

const RATE_URL = 'https://api.frankfurter.dev/v1/latest?from=EUR&to=USD';
const pos = (x) => (typeof x === 'number' && x > 0 ? x : null);

/** Off by more than both 30% and $2. */
export const disagrees = (tcgUsd, refUsd) => Math.abs(refUsd - tcgUsd) > Math.max(0.3 * tcgUsd, 2);

/** Cardmarket's trend for a version (its "holo" figures are reverse holos), in EUR; null if none. */
export function cardmarketFor(card, variant) {
  const cm = card?.pricing?.cardmarket;
  if (!cm) return null;
  const sfx = variant === 'reverse-holofoil' ? '-holo' : '';
  const eur = pos(cm[`trend${sfx}`]);
  return eur == null ? null : { eur, avg30: pos(cm[`avg30${sfx}`]), updated: cm.updated ?? null };
}

/**
 * EUR→USD from Frankfurter, fetched once per UTC day; the last known rate with the day it was
 * fetched when offline, else null.
 * @returns {Promise<{rate: number, date: string}|null>}
 */
export async function getEurUsd({ now = new Date(), fetchFn = fetch } = {}) {
  const day = now.toISOString().slice(0, 10);
  const { eurUsd } = await getSettings();
  if (eurUsd?.date === day) return { rate: eurUsd.rate, date: eurUsd.date };
  try {
    const res = await fetchFn(RATE_URL);
    const rate = res.ok ? (await res.json())?.rates?.USD : null;
    if (typeof rate === 'number') {
      await setSettings({ eurUsd: { date: day, rate } });
      return { rate, date: day };
    }
  } catch {
    // offline: fall through to the last known rate
  }
  return typeof eurUsd?.rate === 'number' ? { rate: eurUsd.rate, date: eurUsd.date } : null;
}

/**
 * @param {{tcgplayer: {usd, updated?}|null, pokeinvest: {usd, sales, date?}|null, cardmarket: {usd, updated?, eur?, rate?, rateDate?}|null}} r
 * @returns {{disagree: boolean, refs: Array<{source: string, usd: number, date: string|null, sales?: number}>}}
 */
export function crossCheck({ tcgplayer, pokeinvest, cardmarket }) {
  const refs = [];
  if (tcgplayer) refs.push({ source: 'TCGplayer', usd: tcgplayer.usd, date: tcgplayer.updated ?? null });
  if (pokeinvest) refs.push({ source: 'PokeInvest sold', usd: pokeinvest.usd, date: pokeinvest.date ?? null, sales: pokeinvest.sales });
  if (cardmarket) refs.push({ source: 'Cardmarket trend', usd: cardmarket.usd, date: cardmarket.updated ?? null, eur: cardmarket.eur, rate: cardmarket.rate, rateDate: cardmarket.rateDate ?? null });
  const disagree = !!tcgplayer && refs.slice(1).some((r) => disagrees(tcgplayer.usd, r.usd));
  return { disagree, refs };
}
