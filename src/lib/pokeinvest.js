// PokeInvest (https://www.pokeinvest.io): graded and ungraded sold prices, with the owner's free key.
// The key and every result stay on this phone (terms: no redistribution; show "Prices by PokeInvest").
import { createStore, get, set, clear } from 'idb-keyval';
import { getSettings, setSettings, updateSettings } from './store.js';

export const API = 'https://www.pokeinvest.io';
export const MONTHLY_CAP = 1000;
export const AUTO_STOP = 900; // automatic refreshes stop here; lookups the owner opens still go through
export const TTL_DAYS = 7;
const ERROR_TTL_DAYS = 1; // a server error is not retried automatically for a day
const DAY_MS = 24 * 3600 * 1000;

const cache = createStore('card-vault-pi', 'pi');

export const _clearPi = () => clear(cache);

const monthOf = (now) => now.toISOString().slice(0, 7);

/** {used, cap} for the month `now` falls in. */
export async function piUsage(now = new Date()) {
  const { piUsage: u } = await getSettings();
  return { used: u?.month === monthOf(now) ? u.n : 0, cap: MONTHLY_CAP };
}

/** Count one call (atomically, so overlapping lookups all count). */
async function countCall(now) {
  const month = monthOf(now);
  await updateSettings((s) => ({ piUsage: { month, n: (s.piUsage?.month === month ? s.piUsage.n : 0) + 1 } }));
}

async function setUsed(now, n) {
  await setSettings({ piUsage: { month: monthOf(now), n } });
}

/** Save the owner's key (trimmed; empty clears it). A new key is trusted again. */
export async function setPiKey(key) {
  const k = typeof key === 'string' ? key.trim() : '';
  await setSettings({ piKey: k || null, piKeyBad: false });
}

const num = (x) => (typeof x === 'number' ? x : null);
const gradeValue = (g) => (Number.isFinite(Number(g)) ? Number(g) : g);

function trim(raw) {
  const u = raw.ungraded;
  return {
    name: raw.name ?? null,
    setName: raw.set_name ?? null,
    pageUrl: raw.page_url ?? null,
    ungraded: u && typeof u.median_usd === 'number'
      ? {
          medianUsd: u.median_usd,
          sales: u.sales ?? 0,
          windowDays: u.window_days ?? null,
          newestSale: u.newest_sale?.date ? { date: u.newest_sale.date, usd: num(u.newest_sale.usd) } : null,
        }
      : null,
    graded: (raw.graded || [])
      .filter((g) => typeof g.median_usd === 'number')
      .map((g) => ({
        grader: g.grader,
        grade: gradeValue(g.grade),
        medianUsd: g.median_usd,
        lowUsd: num(g.low_usd),
        highUsd: num(g.high_usd),
        sales: g.sales ?? 0,
        windowDays: g.window_days ?? null,
        newestDate: g.newest_sale?.date ?? null,
      })),
  };
}

/**
 * Prices for a TCGplayer product id or a pi_ id.
 * @returns {Promise<{status: 'ok'|'none'|'nokey'|'badkey'|'limit'|'offline', data?: object, fetchedAt?: string}>}
 */
export async function getPiPrices(ref, { auto = false, now = new Date(), fetchFn = fetch } = {}) {
  const s = await getSettings();
  if (!s.piKey) return { status: 'nokey' };
  if (s.piKeyBad) return { status: 'badkey' };
  const key = String(ref);
  const hit = await get(key, cache);
  const age = hit ? now.getTime() - Date.parse(hit.fetchedAt) : Infinity;
  // A stale copy to fall back on: the last good answer, kept across later errors.
  const stale = hit?.data ? { status: 'offline', data: hit.data, fetchedAt: hit.okAt ?? hit.fetchedAt } : { status: 'offline' };
  if (hit?.status === 'error' && age < ERROR_TTL_DAYS * DAY_MS) return stale;
  if (hit && hit.status !== 'error' && age < TTL_DAYS * DAY_MS) {
    return hit.status === 'ok' ? { status: 'ok', data: hit.data, fetchedAt: hit.fetchedAt } : { status: 'none', fetchedAt: hit.fetchedAt };
  }
  const { used } = await piUsage(now);
  if (auto && used >= AUTO_STOP) return { status: 'limit' };

  let res;
  try {
    res = await fetchFn(`${API}/api/prices/${encodeURIComponent(key)}`, { headers: { 'X-API-Key': s.piKey } });
  } catch {
    return stale; // no call reached PokeInvest, so nothing is counted
  }
  await countCall(now);
  if (res.status === 401 || res.status === 403) {
    await setSettings({ piKeyBad: true });
    return { status: 'badkey' };
  }
  if (res.status === 429) {
    await setUsed(now, MONTHLY_CAP);
    return { status: 'limit' };
  }
  const fetchedAt = now.toISOString();
  async function cacheError() {
    await set(key, { fetchedAt, status: 'error', data: hit?.data, okAt: hit?.data ? hit.okAt ?? hit.fetchedAt : undefined }, cache);
    return stale;
  }
  if (res.status === 404) {
    await set(key, { fetchedAt, status: 'none' }, cache);
    return { status: 'none', fetchedAt };
  }
  if (!res.ok) return cacheError();
  let raw;
  try {
    raw = await res.json();
  } catch {
    // A proxy error page can arrive as 200 text/html: treat it like a server error, not a crash.
    return cacheError();
  }
  // A bare number can also be PokeInvest's own id: only trust the answer if it is the product we asked for.
  if (/^\d+$/.test(key) && raw.tcgplayer_id != null && String(raw.tcgplayer_id) !== key) {
    await set(key, { fetchedAt, status: 'none' }, cache);
    return { status: 'none', fetchedAt };
  }
  const data = trim(raw);
  await set(key, { fetchedAt, status: 'ok', data }, cache);
  return { status: 'ok', data, fetchedAt };
}

/** One grade's figures, e.g. gradeOf(data, 'PSA', 10); null when PokeInvest has no sales for it. */
export function gradeOf(data, company, grade) {
  if (!data) return null;
  const c = String(company).toUpperCase();
  return data.graded.find((g) => String(g.grader).toUpperCase() === c && Number(g.grade) === Number(grade)) ?? null;
}

/** Keyless search (not counted against the monthly calls), for cards PokeInvest can't find by product id. */
export async function searchPi(q, fetchFn = fetch) {
  const res = await fetchFn(`${API}/api/search?q=${encodeURIComponent(q)}&limit=8`);
  if (!res.ok) return [];
  let body;
  try {
    body = await res.json();
  } catch {
    return [];
  }
  return (body.cards || []).map(({ id, name, number, set, type }) => ({ id, name, number, set, type }));
}

/** When this ref was last fetched (ISO), or null if never or its error has expired (it is due again). */
export async function piCachedAt(ref, now = new Date()) {
  const hit = await get(String(ref), cache);
  if (!hit) return null;
  if (hit.status === 'error' && now.getTime() - Date.parse(hit.fetchedAt) >= ERROR_TTL_DAYS * DAY_MS) return null;
  return hit.fetchedAt;
}
