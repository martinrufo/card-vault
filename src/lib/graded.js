// Graded prices: the owner's own entries first, PokeInvest's sold medians when there are none.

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
