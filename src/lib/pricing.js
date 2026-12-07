const META = new Set(['unit', 'updated']);
const PREFERRED = ['holofoil', 'normal', 'reverse-holofoil'];

/**
 * USD price for one variant, from TCGplayer via TCGdex. Market price, else mid price, else null.
 * @returns {{usd: number, source: 'TCGplayer', kind: 'market'|'mid', updated: string|null} | null}
 */
export function priceFor(card, variant) {
  const tp = card?.pricing?.tcgplayer;
  const v = tp?.[variant];
  if (!v) return null;
  const market = typeof v.marketPrice === 'number';
  const usd = market ? v.marketPrice : v.midPrice;
  if (typeof usd !== 'number') return null;
  return { usd, source: 'TCGplayer', kind: market ? 'market' : 'mid', updated: tp.updated || null };
}

/** Variants that TCGplayer prices for this card. */
export function priceVariants(card) {
  const tp = card?.pricing?.tcgplayer;
  if (!tp) return [];
  return Object.keys(tp).filter((k) => !META.has(k) && tp[k] && typeof tp[k] === 'object');
}

export function defaultVariant(card) {
  const vs = priceVariants(card);
  return PREFERRED.find((v) => vs.includes(v)) || vs[0] || (card?.variants?.includes('holo') ? 'holofoil' : 'normal');
}

const LABELS = {
  normal: 'Normal',
  holofoil: 'Holo',
  'reverse-holofoil': 'Reverse holo',
  '1st-edition': '1st Edition',
  '1st-edition-holofoil': '1st Ed. holo',
  '1st-edition-normal': '1st Edition',
  unlimited: 'Unlimited',
  'unlimited-holofoil': 'Unlimited holo',
};
export function variantLabel(v) {
  return LABELS[v] || v.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
