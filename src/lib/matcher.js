// Picture matching: find the card whose artwork fingerprint is closest to the photo,
// then decide how sure we are by checking it against the number OCR read.
import { unpackIndex } from './cardindex.js';
import { similarity } from './fingerprint.js';

/** Provisional; replaced by values measured on the owner's photos (plan Task 10). */
export const DEFAULT_THRESHOLDS = { high: 0.85, margin: 0.06 };
/** Continuous mode adds without a tap only once thresholds are calibrated. */
export const AUTO_ADD_ENABLED = false;

let pending = null;

/**
 * Fetch the index once per session. Resolves null on any failure (offline, missing, corrupt);
 * a failed load is forgotten so the next scan tries again.
 */
export function loadIndex(base = document.baseURI) {
  if (pending) return pending;
  pending = (async () => {
    try {
      const [jr, br] = await Promise.all([
        fetch(new URL('data/card-index.json', base)),
        fetch(new URL('data/card-index.bin', base)),
      ]);
      if (!jr.ok || !br.ok) throw new Error('Card index unavailable');
      return unpackIndex(await jr.json(), await br.arrayBuffer());
    } catch {
      return null;
    }
  })();
  pending.then((idx) => { if (!idx) pending = null; });
  return pending;
}

/** @returns {Array<{id: string, score: number}>} best k, highest score first */
export function topMatches(index, fp, k = 5) {
  const best = [];
  for (let i = 0; i < index.size; i++) {
    const score = similarity(fp, index.row(i));
    if (best.length === k && score <= best[k - 1].score) continue;
    let j = best.length < k ? best.length : k - 1;
    while (j > 0 && best[j - 1].score < score) {
      best[j] = best[j - 1];
      j--;
    }
    best[j] = { id: index.ids[i], score };
  }
  return best;
}

const unique = (ids) => [...new Set(ids)];

/**
 * @param {{matches: Array<{id: string, score: number}>, ocrIds?: string[]}} input
 * confirmed: the printed number agrees with the picture. Only a confirmed match may be added without a tap:
 * a reprint with identical art in a set newer than the index looks "high" by picture alone.
 * @returns {{ids: string[], confidence: 'high'|'medium'|'low', confirmed: boolean}}
 */
export function decide({ matches = [], ocrIds = [] }, thresholds = DEFAULT_THRESHOLDS) {
  const picture = matches.map((m) => m.id);
  const top = matches[0];
  if (top && ocrIds.includes(top.id)) return { ids: unique([top.id, ...ocrIds, ...picture]), confidence: 'high', confirmed: true };

  const margin = top ? top.score - (matches[1]?.score ?? 0) : 0;
  const strong = top && top.score >= thresholds.high && margin >= thresholds.margin;
  // The number read wins any disagreement: the picture can't know cards newer than the index.
  if (ocrIds.length) return { ids: unique([...ocrIds, ...picture]), confidence: 'medium', confirmed: false };
  if (strong) return { ids: picture, confidence: 'high', confirmed: false };
  // A weak picture alone is still worth offering, but only as suggestions to pick from.
  return { ids: picture, confidence: 'low', confirmed: false };
}
