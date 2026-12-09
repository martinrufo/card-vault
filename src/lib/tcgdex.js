import { numberVariants, parseCollectorNumber, rankCandidates } from './parse.js';

const BASE = 'https://api.tcgdex.net/v2/en';
const MAX_DETAILS = 10;

export class TcgdexError extends Error {
  constructor(message, { offline = false, status = null } = {}) {
    super(message);
    this.name = 'TcgdexError';
    this.offline = offline;
    this.status = status;
  }
}

async function api(path) {
  let res;
  try {
    res = await fetch(BASE + path);
  } catch (e) {
    throw new TcgdexError("Couldn't reach the card database", { offline: true });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new TcgdexError(`Card database error (${res.status})`, { status: res.status });
  try {
    return await res.json();
  } catch {
    // A 200 with an HTML proxy/error page must not surface as an unhandled SyntaxError.
    throw new TcgdexError(`Card database error (${res.status})`, { status: res.status });
  }
}

const img = (base, q) => (base ? `${base}/${q}.webp` : null);

/**
 * @typedef {{id: string, name: string, number: string, rarity: string|null, image: string|null, thumb: string|null,
 *   set: {id: string, name: string, official: number|null}, variants: string[], pricing: object|null, fetchedAt: string}} CardInfo
 */

/** Map a full TCGdex card to CardInfo. */
export function toCardInfo(c) {
  return {
    id: c.id,
    name: c.name,
    number: c.localId,
    rarity: c.rarity || null,
    image: img(c.image, 'high'),
    thumb: img(c.image, 'low'),
    set: { id: c.set?.id, name: c.set?.name, official: c.set?.cardCount?.official ?? null },
    variants: Object.entries(c.variants || {})
      .filter(([, on]) => on)
      .map(([k]) => k),
    pricing: c.pricing || null,
    fetchedAt: new Date().toISOString(),
  };
}

/** Map a brief search result (id, localId, name, image) to a partial CardInfo. */
function toBrief(c) {
  return {
    id: c.id,
    name: c.name,
    number: c.localId,
    image: img(c.image, 'high'),
    thumb: img(c.image, 'low'),
    set: { id: c.id.slice(0, c.id.lastIndexOf('-')), name: null, official: null },
    brief: true,
  };
}

/** @returns {Promise<CardInfo>} */
export async function getCard(id) {
  const c = await api(`/cards/${encodeURIComponent(id)}`);
  if (!c) throw new TcgdexError('Card not found', { status: 404 });
  return toCardInfo(c);
}

let setsPromise = null;
export function _resetSetsCache() {
  setsPromise = null;
  pocketPromise = null;
}
function getSets() {
  if (!setsPromise) {
    setsPromise = api('/sets').catch((e) => {
      setsPromise = null;
      throw e;
    });
  }
  return setsPromise;
}

// TCG Pocket is a digital-only game; its cards can't be in a physical collection.
let pocketPromise = null;
const POCKET_FALLBACK = /^(A\d|B\d|P-A)/;
function getPocketSetIds() {
  if (!pocketPromise) {
    pocketPromise = api('/series/tcgp')
      .then((s) => new Set((s?.sets || []).map((x) => x.id)))
      .catch(() => {
        pocketPromise = null;
        return null;
      });
  }
  return pocketPromise;
}
async function isPocketSet() {
  const ids = await getPocketSetIds();
  return (setId) => (ids ? ids.has(setId) : POCKET_FALLBACK.test(setId));
}

// Non-enumerable, so the array still compares and spreads like a plain list.
const withMatched = (arr, n) => Object.defineProperty(arr, 'matched', { value: n, enumerable: false });

/** Full details for up to MAX_DETAILS ids; `.matched` says how many ids there were in all. */
async function details(ids) {
  const out = (await Promise.all(ids.slice(0, MAX_DETAILS).map((id) => getCard(id).catch(() => null)))).filter(Boolean);
  return withMatched(out, ids.length);
}

/**
 * Find cards by printed collector number. The printed total ("/189") picks the set when it can.
 * @param {string} number as printed, e.g. "136", "025", "TG12"
 * @param {string|null} total as printed, e.g. "189", "TG30"
 * @param {string|null} [name] name hint, narrows the fallback search
 * @param {string|null} [setId] set the printed code names, e.g. "svp"
 * @returns {Promise<CardInfo[]>}
 */
export async function findByNumber(number, total, name = null, setId = null) {
  const forms = numberVariants(number);

  // The printed code already names the set (Scarlet & Violet promos).
  if (setId) {
    const set = await api(`/sets/${encodeURIComponent(setId)}`);
    const ids = (set?.cards || []).filter((c) => forms.includes(c.localId)).map((c) => c.id);
    if (ids.length) return details(ids);
  }

  const totalNum = total ? Number(String(total).replace(/^[A-Z]+/, '')) : NaN;
  if (Number.isFinite(totalNum) && totalNum > 0) {
    const sets = (await getSets()) || [];
    const pocket = await isPocketSet();
    const isSubset = /^[A-Z]/.test(total);
    const matching = sets.filter((s) =>
      !pocket(s.id) && (isSubset ? s.id.toLowerCase().endsWith(total.slice(0, 2).toLowerCase()) : s.cardCount?.official === totalNum)
    );
    const setDetails = await Promise.all(matching.map((s) => api(`/sets/${encodeURIComponent(s.id)}`).catch(() => null)));
    const found = setDetails.filter(Boolean);
    const codes = new Map(found.map((s) => [s.id, s.abbreviation?.official ?? null]));
    const ids = found.flatMap((s) => (s.cards || []).filter((c) => forms.includes(c.localId)).map((c) => c.id));
    // Keep the printed set code so the ranker can tell same-size sets apart.
    if (ids.length) return (await details(ids)).map((c) => ({ ...c, set: { ...c.set, code: codes.get(c.set.id) ?? null } }));
  }

  // Fallback: number search is a substring match, so keep exact hits only.
  const nameQ = name ? `&name=${encodeURIComponent(name)}` : '';
  const lists = await Promise.all(forms.map((f) => api(`/cards?localId=${encodeURIComponent(f)}${nameQ}`)));
  const ids = [...new Set(lists.flat().filter((c) => c && forms.includes(c.localId)).map((c) => c.id))];
  return details(ids);
}

/**
 * Free-text search: "pikachu", "furret 136/189", "136/189", "SWSH050".
 * Number queries return full CardInfo; name-only queries return brief results (no prices).
 */
export async function searchCards(q) {
  const query = (q || '').trim();
  if (!query) return [];
  const bare = query.match(/(?<![\w/])(\d{1,3})(?![\w/])/);
  const num = parseCollectorNumber(query) || (bare ? { number: bare[1], total: null } : null);
  const name = query.replace(/\S*\d\S*/g, ' ').replace(/\s+/g, ' ').trim() || null;
  if (num) {
    const found = await findByNumber(num.number, num.total, name, num.setId ?? null);
    if (found.length || !name) return withMatched(rankCandidates(found, { total: num.total, name }), found.matched ?? found.length);
  }
  return searchByName(name || query);
}

/**
 * Every card whose name matches, newest set first, with set names filled in.
 * Skips TCG Pocket (digital) and cards without a picture.
 */
async function searchByName(q) {
  const [list, sets, pocket] = await Promise.all([
    api(`/cards?name=${encodeURIComponent(q)}`),
    getSets().catch(() => []),
    isPocketSet(),
  ]);
  const order = new Map((sets || []).map((s, i) => [s.id, i]));
  const names = new Map((sets || []).map((s) => [s.id, s.name]));
  return (list || [])
    .filter((c) => c.image)
    .map(toBrief)
    .filter((c) => !pocket(c.set.id))
    .map((c) => ({ ...c, releaseOrder: order.get(c.set.id) ?? -1, set: { ...c.set, name: names.get(c.set.id) ?? null } }))
    .sort(
      (a, b) =>
        (order.get(b.set.id) ?? -1) - (order.get(a.set.id) ?? -1) ||
        String(a.number).localeCompare(String(b.number), undefined, { numeric: true })
    );
}
