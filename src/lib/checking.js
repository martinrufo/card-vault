import { itemKey } from './totals.js';

// Centering measured for a card you're only considering: kept in memory, never in the Vault, gone on reload.
const checks = new Map();

export function setChecking(cardId, variant, centering) {
  checks.set(itemKey({ cardId, variant }), centering);
}

export function getChecking(cardId, variant) {
  return checks.get(itemKey({ cardId, variant })) ?? null;
}

export function clearChecking(cardId, variant) {
  checks.delete(itemKey({ cardId, variant }));
}

/** Test-only: forget every check. */
export function _reset() {
  checks.clear();
}
