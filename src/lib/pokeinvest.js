// PokeInvest (https://www.pokeinvest.io): graded and ungraded sold prices, with the owner's free key.
// The key and every result stay on this phone (terms: no redistribution; show "Prices by PokeInvest").
import { createStore, get, set, clear } from 'idb-keyval';
import { getSettings, setSettings } from './store.js';

export const API = 'https://www.pokeinvest.io';
export const MONTHLY_CAP = 1000;
export const AUTO_STOP = 900; // automatic refreshes stop here; lookups the owner opens still go through
export const TTL_DAYS = 7;
const DAY_MS = 24 * 3600 * 1000;

const cache = createStore('card-vault-pi', 'pi');

export const _clearPi = () => clear(cache);

const monthOf = (now) => now.toISOString().slice(0, 7);

/** {used, cap} for the month `now` falls in. */
export async function piUsage(now = new Date()) {
  const { piUsage: u } = await getSettings();
  return { used: u?.month === monthOf(now) ? u.n : 0, cap: MONTHLY_CAP };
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
  if (hit && now.getTime() - Date.parse(hit.fetchedAt) < TTL_DAYS * DAY_MS) {
    return hit.status === 'ok' ? { status: 'ok', data: hit.data, fetchedAt: hit.fetchedAt } : { status: 'none', fetchedAt: hit.fetchedAt };
  }
  const { used } = await piUsage(now);
  if (auto && used >= AUTO_STOP) return { status: 'limit' };
  await setUsed(now, used + 1);

  let res;
  try {
    res = await fetchFn(`${API}/api/prices/${encodeURIComponent(key)}`, { headers: { 'X-API-Key': s.piKey } });
  } catch {
    return hit?.status === 'ok' ? { status: 'offline', data: hit.data, fetchedAt: hit.fetchedAt } : { status: 'offline' };
  }
  if (res.status === 401 || res.status === 403) {
    await setSettings({ piKeyBad: true });
    return { status: 'badkey' };
  }
  if (res.status === 429) {
    await setUsed(now, MONTHLY_CAP);
    return { status: 'limit' };
  }
  const fetchedAt = now.toISOString();
  if (res.status === 404) {
    await set(key, { fetchedAt, status: 'none' }, cache);
    return { status: 'none', fetchedAt };
  }
  if (!res.ok) {
    return hit?.status === 'ok' ? { status: 'offline', data: hit.data, fetchedAt: hit.fetchedAt } : { status: 'offline' };
  }
  const raw = await res.json();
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
  const body = await res.json();
  return (body.cards || []).map(({ id, name, number, set, type }) => ({ id, name, number, set, type }));
}

/** When this ref was last fetched (ISO), or null if never. */
export async function piCachedAt(ref) {
  return (await get(String(ref), cache))?.fetchedAt ?? null;
}
