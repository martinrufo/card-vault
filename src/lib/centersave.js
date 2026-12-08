import { loadCard } from './cards.js';
import { defaultVariant } from './pricing.js';
import { addItem, getItem, updateItem } from './store.js';
import { itemKey } from './totals.js';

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
