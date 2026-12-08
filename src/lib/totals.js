/** Entry key. Raw cards keep v1's `cardId|variant`; graded copies add `|PSA-10` and `|cert` if known. */
export const itemKey = (it) => {
  const base = `${it.cardId}|${it.variant}`;
  if (!it.grade) return base;
  const g = `${base}|${it.grade.company}-${it.grade.grade}`;
  return it.grade.cert ? `${g}|${it.grade.cert}` : g;
};

/** A sealed product entry (booster box, ETB…), priced from the sealed catalog. */
export const isSealedItem = (it) => it?.kind === 'sealed';

/** "PSA 10" for a graded entry, null for a raw one. */
export const gradeLabel = (it) => (it.grade ? `${it.grade.company} ${it.grade.grade}` : null);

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
