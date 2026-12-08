import { createStore, get, set, del, entries, clear, update } from 'idb-keyval';
import { itemKey } from './totals.js';

// Separate DBs per store: idb-keyval's createStore makes one object store per database.
const items = createStore('card-vault-items', 'items');
const settings = createStore('card-vault-settings', 'settings');
const cards = createStore('card-vault-cards', 'cards');

const DEFAULT_SETTINGS = { fee: 25, lastExportAt: null, piKey: null, piKeyBad: false, piUsage: { month: null, n: 0 }, piMatch: {} };
const DAY = 24 * 3600 * 1000;

/**
 * One row in the Vault. Sealed products and graded slabs reuse cardId/variant so v1 backups stay valid.
 * @typedef {object} PortfolioItem
 * @property {string} cardId
 * @property {string} variant
 * @property {number} qty
 * @property {string} name
 * @property {string|null} setName
 * @property {string} number
 * @property {string|null} thumb
 * @property {string} addedAt
 * @property {'sealed'} [kind] sealed products only
 * @property {number} [productId] sealed products only
 * @property {{company: string, grade: number, cert?: string}} [grade] graded slabs only
 * @property {string} [notes]
 * @property {number|null} [psa10Price]
 * @property {number|null} [psa9Price]
 * @property {number|null} [myValue] your own value per copy, used only when TCGplayer has no raw price
 * @property {{front: object, back?: object, wear: string, ceiling: number, thumb?: string}} [centering]
 */

/** @returns {Promise<PortfolioItem[]>} */
export async function listItems() {
  return (await entries(items)).map(([, v]) => v);
}

export async function getItem(key) {
  return (await get(key, items)) || null;
}

/**
 * Add a card; the same card + variant (+ grade) bumps the quantity.
 * @param {{company: string, grade: number, cert?: string}|null} [grade] for a graded slab
 */
export async function addItem(card, variant, grade = null) {
  const key = itemKey({ cardId: card.id, variant, grade });
  let result;
  await update(
    key,
    (old) => {
      result = old
        ? { ...old, qty: old.qty + 1 }
        : {
            cardId: card.id,
            variant,
            qty: 1,
            name: card.name,
            setName: card.set?.name ?? null,
            number: card.number,
            thumb: card.thumb ?? null,
            addedAt: new Date().toISOString(),
            ...(grade ? { grade } : {}),
          };
      return result;
    },
    items
  );
  if (card.pricing !== undefined && !card.brief) await putCachedCard(card);
  return result;
}

/**
 * Add a sealed product from the sealed catalog; the same product bumps the quantity.
 * Sealed entries keep v1's cardId/variant fields (cardId 'tcgp-<productId>', variant 'sealed') so backups stay valid.
 * @param {{id: number, name: string, set: string, image: string|null}} product
 */
export async function addSealed(product) {
  const entry = { kind: 'sealed', productId: product.id, cardId: `tcgp-${product.id}`, variant: 'sealed' };
  let result;
  await update(
    itemKey(entry),
    (old) => {
      result = old
        ? { ...old, qty: old.qty + 1 }
        : { ...entry, qty: 1, name: product.name, setName: product.set ?? null, number: '', thumb: product.image ?? null, addedAt: new Date().toISOString() };
      return result;
    },
    items
  );
  return result;
}

export async function updateItem(key, patch) {
  let result = null;
  await update(key, (old) => (old ? (result = { ...old, ...patch }) : undefined), items);
  return result;
}

/** Change the quantity in one atomic step, so quick taps all count. Stays at 1 or more. */
export async function adjustQty(key, delta) {
  let result = null;
  await update(key, (old) => (old ? (result = { ...old, qty: Math.max(1, old.qty + delta) }) : undefined), items);
  return result;
}

/** Move an entry to another version of the same card; merges into an existing entry for that version. */
export async function changeVariant(key, variant) {
  const old = await getItem(key);
  if (!old || old.variant === variant) return old;
  const newKey = itemKey({ ...old, variant });
  const existing = await getItem(newKey);
  // Existing entries win when both have a value; values only the old entry has (notes, myValue,
  // prices, centering, wear) come along. The editor stores blanks as undefined/null, so those don't win.
  const filled = existing && Object.fromEntries(Object.entries(existing).filter(([, v]) => v != null));
  const next = existing ? { ...old, ...filled, qty: existing.qty + old.qty } : { ...old, variant };
  await set(newKey, next, items);
  await del(key, items);
  return next;
}

export async function removeItem(key) {
  await del(key, items);
}

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...((await get('settings', settings)) || {}) };
}

export async function setSettings(patch) {
  return updateSettings(() => patch);
}

/** Read-modify-write in one transaction, so concurrent writers don't overwrite each other. fn(current) → patch. */
export async function updateSettings(fn) {
  let next;
  await update('settings', (old) => {
    const current = { ...DEFAULT_SETTINGS, ...(old || {}) };
    next = { ...current, ...fn(current) };
    return next;
  }, settings);
  return next;
}

/** Build the backup file text. Does not count as a backup until markExported() after it was saved/shared. */
export async function exportJSON() {
  const s = await getSettings();
  return JSON.stringify({ app: 'card-vault', version: 1, exportedAt: new Date().toISOString(), items: await listItems(), settings: { fee: s.fee, piMatch: s.piMatch } }, null, 2);
}

export async function markExported(at = new Date()) {
  await setSettings({ lastExportAt: at.toISOString() });
}

export class ImportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ImportError';
  }
}

const validItem = (it) =>
  it && typeof it.cardId === 'string' && typeof it.variant === 'string' && Number.isInteger(it.qty) && it.qty > 0;

// A hand-edited backup may drop display fields; fill them so sorting and rows still work.
const normalizeItem = (it) => ({
  ...it,
  name: typeof it.name === 'string' && it.name ? it.name : it.cardId,
  number: typeof it.number === 'string' ? it.number : String(it.number ?? ''),
  setName: typeof it.setName === 'string' ? it.setName : null,
  thumb: typeof it.thumb === 'string' ? it.thumb : null,
  addedAt: typeof it.addedAt === 'string' && !Number.isNaN(Date.parse(it.addedAt)) ? it.addedAt : new Date().toISOString(),
});

/** Replace the portfolio with a backup file. Throws ImportError and changes nothing if the file is bad. */
export async function importJSON(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("That file isn't a Card Vault backup.");
  }
  if (!data || data.app !== 'card-vault') throw new ImportError("That file isn't a Card Vault backup.");
  if (data.version !== 1) {
    throw new ImportError(Number(data.version) > 1
      ? 'This backup is from a newer version of Card Vault.'
      : 'This backup is from an older or unknown version of Card Vault.');
  }
  if (!Array.isArray(data.items) || !data.items.every(validItem)) throw new ImportError('This backup is damaged.');

  await clear(items);
  for (const it of data.items) await set(itemKey(it), normalizeItem(it), items);
  const fee = Number(data.settings?.fee);
  if (Number.isFinite(fee) && fee >= 0) await setSettings({ fee });
  // Manual PokeInvest matches are not secret; the API key is never exported.
  const piMatch = data.settings?.piMatch;
  if (piMatch && typeof piMatch === 'object' && !Array.isArray(piMatch)) {
    await setSettings({ piMatch: Object.fromEntries(Object.entries(piMatch).filter(([, v]) => typeof v === 'string')) });
  }
  return { imported: data.items.length };
}

// Safari may clear a site's storage after 7 days of browser use without a visit, so remind at 7 days,
// or sooner once a batch of new cards isn't backed up yet.
const REMIND_DAYS = 7;
const REMIND_NEW_CARDS = 10;

export async function needsBackupReminder(now = new Date()) {
  const all = await listItems();
  if (all.length === 0) return false;
  const { lastExportAt } = await getSettings();
  if (!lastExportAt) return true;
  const last = new Date(lastExportAt).getTime();
  if (now.getTime() - last > REMIND_DAYS * DAY) return true;
  return all.filter((it) => new Date(it.addedAt).getTime() > last).length >= REMIND_NEW_CARDS;
}

const sameDay = (a, b) => a.toDateString() === b.toDateString();

/** Cached CardInfo if fetched today (local time), else null. allowStale returns any cached copy. */
export async function getCachedCard(id, { allowStale = false } = {}) {
  const c = await get(id, cards);
  if (!c) return null;
  if (allowStale || sameDay(new Date(c.fetchedAt), new Date())) return c;
  return null;
}

export async function putCachedCard(card) {
  await set(card.id, card, cards);
}

export async function _clearAll() {
  await Promise.all([clear(items), clear(settings), clear(cards)]);
}
