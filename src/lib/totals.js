export const itemKey = (it) => `${it.cardId}|${it.variant}`;

/**
 * @param {Array<{cardId: string, variant: string, qty: number}>} items
 * @param {Map<string, number|null>} prices keyed by itemKey
 * @returns {{total: number, unpriced: number, cards: number}} unpriced and cards count copies
 */
export function portfolioTotals(items, prices) {
  let cents = 0;
  let unpriced = 0;
  let cards = 0;
  for (const it of items) {
    cards += it.qty;
    const p = prices.get(itemKey(it));
    if (typeof p === 'number') cents += Math.round(p * 100) * it.qty;
    else unpriced += it.qty;
  }
  return { total: cents / 100, unpriced, cards };
}
