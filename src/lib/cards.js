import { getCard } from './tcgdex.js';
import { getCachedCard, putCachedCard } from './store.js';

/**
 * Card detail with a same-day cache; falls back to a stale copy when offline.
 * @returns {Promise<{card: import('./tcgdex.js').CardInfo, stale: boolean}>}
 */
export async function loadCard(id, { fresh = false } = {}) {
  if (!fresh) {
    const hit = await getCachedCard(id);
    if (hit) return { card: hit, stale: false };
  }
  try {
    const card = await getCard(id);
    await putCachedCard(card);
    return { card, stale: false };
  } catch (e) {
    const old = await getCachedCard(id, { allowStale: true });
    if (old) return { card: old, stale: true };
    throw e;
  }
}
