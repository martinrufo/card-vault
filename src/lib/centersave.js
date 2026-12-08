import { loadCard } from './cards.js';
import { defaultVariant } from './pricing.js';
import { addItem, getItem, updateItem } from './store.js';
import { itemKey, isSealedItem } from './totals.js';
import { setChecking } from './checking.js';

/**
 * Save a centering measurement to the Vault.
 * With a variant in the URL an existing entry is updated from the local store alone, so saving works
 * offline; the card is loaded (and the entry added) only when there is nothing to update.
 * @param {{cardId: string, variant?: string|null, centering: object}} input
 * @returns {Promise<{cardId: string, variant: string, added: boolean}>}
 */
export async function saveCenteringMeasurement({ cardId, variant, centering }, deps = {}) {
  const {
    loadCard: load = loadCard,
    getItem: get = getItem,
    addItem: add = addItem,
    updateItem: update = updateItem,
  } = deps;

  let card = null;
  let chosen = variant || null;
  let key = chosen ? itemKey({ cardId, variant: chosen }) : null;
  let existing = key ? await get(key) : null;

  if (!existing) {
    ({ card } = await load(cardId));
    chosen = chosen || defaultVariant(card);
    key = itemKey({ cardId: card.id, variant: chosen });
    existing = await get(key);
    if (!existing) await add(card, chosen);
  }

  await update(key, { centering });
  return { cardId: card?.id ?? cardId, variant: chosen, added: !existing };
}

/**
 * Keep a measurement for a card you're only considering: the card page shows its verdict, the Vault is untouched.
 * Without a variant in the URL (straight from a scan) it uses the card's default version, as the card page does.
 * @returns {Promise<{cardId: string, variant: string}>}
 */
export async function checkCenteringMeasurement({ cardId, variant, centering }, deps = {}) {
  const { loadCard: load = loadCard, setChecking: keep = setChecking } = deps;
  let id = cardId;
  let chosen = variant || null;
  if (!chosen) {
    const { card } = await load(cardId);
    id = card.id;
    chosen = defaultVariant(card);
  }
  keep(id, chosen, centering);
  return { cardId: id, variant: chosen };
}

/**
 * The version centering works on: the link's, else one you own (the default one first), else the default.
 * A scan doesn't know the version, and measuring your reverse holo must not land on a holo entry.
 */
export function centerVariant(card, requested, items) {
  if (requested) return requested;
  const fallback = defaultVariant(card);
  const owned = items.filter((it) => it.cardId === card.id && !it.grade && !isSealedItem(it)).map((it) => it.variant);
  return owned.includes(fallback) ? fallback : owned[0] ?? fallback;
}
