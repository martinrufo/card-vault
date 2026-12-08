// Price history files (built daily by scripts/build-prices.mjs, read on the phone).
// Shape: {v: 1, dates: ['YYYY-MM-DD', ...], series: {'<productId>:<variant>': [cents|null, ...]}},
// with every series as long as `dates`.

export const SHARDS = 256;
const DAY_MS = 24 * 3600 * 1000;

/** tcgcsv subTypeName → TCGdex variant key: 'Reverse Holofoil' → 'reverse-holofoil'. */
export const variantKey = (subTypeName) => String(subTypeName).trim().toLowerCase().replace(/\s+/g, '-');

export const seriesKey = (productId, variant) => `${productId}:${variant}`;

/** Which history file holds a product: two hex digits. */
export const shardOf = (productId) => (Number(productId) % SHARDS).toString(16).padStart(2, '0');

export const emptyHistory = () => ({ v: 1, dates: [], series: {} });

const cents = (r) => {
  const usd = typeof r?.marketPrice === 'number' ? r.marketPrice : typeof r?.midPrice === 'number' ? r.midPrice : null;
  return usd == null ? null : Math.round(usd * 100);
};

/** A new history with `date`'s prices set (replacing that date if present). */
export function addDay(hist, date, rows) {
  const dates = [...hist.dates];
  let idx = dates.indexOf(date);
  const series = {};
  if (idx === -1) {
    idx = dates.findIndex((d) => d > date);
    if (idx === -1) idx = dates.length;
    dates.splice(idx, 0, date);
    for (const [k, v] of Object.entries(hist.series)) {
      const copy = [...v];
      copy.splice(idx, 0, null);
      series[k] = copy;
    }
  } else {
    for (const [k, v] of Object.entries(hist.series)) {
      const copy = [...v];
      copy[idx] = null;
      series[k] = copy;
    }
  }
  for (const r of rows) {
    const k = seriesKey(r.productId, variantKey(r.subTypeName));
    if (!series[k]) series[k] = new Array(dates.length).fill(null);
    series[k][idx] = cents(r);
  }
  return { v: 1, dates, series };
}

/** Daily points within `dailyDays` of today, Mondays (UTC) before that; all-null series dropped. */
export function compact(hist, today, { dailyDays = 90 } = {}) {
  const t = Date.parse(`${today}T00:00:00Z`);
  const keep = hist.dates.map((d) => {
    const ms = Date.parse(`${d}T00:00:00Z`);
    return t - ms <= dailyDays * DAY_MS || new Date(ms).getUTCDay() === 1;
  });
  const dates = hist.dates.filter((_, i) => keep[i]);
  const series = {};
  for (const [k, v] of Object.entries(hist.series)) {
    const kept = v.filter((_, i) => keep[i]);
    if (kept.some((x) => x != null)) series[k] = kept;
  }
  return { v: 1, dates, series };
}

/** Sealed product: no card Number in its extended data. */
export const isSealed = (product) => !(product.extendedData || []).some((e) => e.name === 'Number');

/** Rows for data/sealed.json from one group's products and prices. */
export function sealedRows(products, prices, group) {
  const byProduct = new Map();
  for (const p of prices) {
    if (!byProduct.has(p.productId)) byProduct.set(p.productId, []);
    byProduct.get(p.productId).push(p);
  }
  return products.filter(isSealed).map((p) => {
    const rows = byProduct.get(p.productId) || [];
    const row = rows.find((r) => r.subTypeName === 'Normal') || rows[0];
    return { id: p.productId, name: p.name, set: group.name, image: p.imageUrl || null, cents: cents(row) };
  });
}

/**
 * Today's sealed rows, plus yesterday's rows for groups that failed this run (matched by set name).
 * Otherwise one failed group silently removes its sealed products from the catalog until the next run.
 */
export function carryFailedSealed(previous, fresh, failedSets) {
  const have = new Set(fresh.map((r) => r.set));
  return [...fresh, ...previous.filter((r) => failedSets.has(r.set) && !have.has(r.set))];
}
