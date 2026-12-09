// Turning OCR text from a card into a collector number and name.
// Crop zones and the "num/den" idea follow t-sinclair2500/pokemon-scanner (MIT).

const DIGIT_FIX = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2' };
const fixDigits = (s) => s.replace(/[OoDIl|iSsBZ]/g, (c) => DIGIT_FIX[c]);

// Subsets like TG12/TG30, GG05/GG70, RC5/RC32, SV12/SV94
// A letter O after the first digit is a misread zero (TG1O -> TG10); fixDigits handles the rest.
const SUBSET = /(?<![A-Za-z0-9])([A-Z]{2})\s?([0-9OoDIl|iSsBZ]{1,3})\s*\/\s*\1\s?([0-9OoDIl|iSsBZ]{1,3})(?![0-9])/;
// Scarlet & Violet promos print "SVP EN 085"; TCGdex keeps them in set svp as "085".
const SV_PROMO = /(?<![A-Za-z0-9])SVP\s*(?:EN\s*)?([0-9OoDIl|iSsBZ]{1,3})(?![0-9])/;
// Plain 136/189, tolerant of misread digits
const PLAIN = /(?<![A-Za-z0-9])([0-9OoDIl|iSsBZ]{1,3})\s*\/\s*([0-9OoDIl|iSsBZ]{1,3})(?![A-Za-z0-9])/g;
// Black-star promos: SWSH123, SV045, SM60, XY120, BW50, HGSS10, DP40
const PROMO = /(?<![A-Za-z0-9])(SWSH|HGSS|SV|SM|XY|BW|DP)\s?([0-9OoDIl|iSsBZ]{1,3})(?![0-9])/;
// 30th Celebration RGB rares print "R/RGB", "G/RGB", "B/RGB"; TCGdex keeps them in set 30th as "R"/"G"/"B".
const RGB_RARE = /(?<![A-Za-z0-9])([RGB])\s*\/\s*RGB(?![A-Za-z0-9])/;

/**
 * @param {string} text OCR text
 * @returns {{number: string, total: string|null, setId?: string} | null}
 */
export function parseCollectorNumber(text) {
  if (!text) return null;

  const sub = text.match(SUBSET);
  if (sub) return { number: sub[1] + fixDigits(sub[2]), total: sub[1] + fixDigits(sub[3]) };

  const svp = text.match(SV_PROMO);
  if (svp) return { number: fixDigits(svp[1]).padStart(3, '0'), total: null, setId: 'svp' };

  const rgb = text.match(RGB_RARE);
  if (rgb) return { number: rgb[1], total: 'RGB', setId: '30th' };

  const plains = [];
  for (const m of text.matchAll(PLAIN)) {
    // Each side must hold at least one real digit, so words like "S/B" don't count.
    if (!/\d/.test(m[1]) || !/\d/.test(m[2])) continue;
    plains.push({ number: fixDigits(m[1]), total: fixDigits(m[2]) });
  }
  if (plains.length) {
    // 30th Celebration Pikachu rares print two numbers, e.g. "023/128" and "01/30".
    // The /128 main-set number identifies the card; /30 alone collides with 19 other sets.
    const main = plains.find((p) => p.total === '128');
    if (main && plains.some((p) => p.total === '30')) return main;
    return plains[0];
  }

  const promo = text.match(PROMO);
  if (promo) return { number: promo[1] + fixDigits(promo[2]), total: null };

  return null;
}

/**
 * TCGdex zero-pads localId differently per set, so try each form.
 * @param {string} number
 * @returns {string[]}
 */
export function numberVariants(number) {
  if (!/^\d+$/.test(number)) return [number];
  const out = [number];
  const stripped = String(parseInt(number, 10));
  const padded = stripped.padStart(3, '0');
  for (const v of [stripped, padded]) if (!out.includes(v)) out.push(v);
  return out;
}

/**
 * Best guess at the Pokémon name in OCR text from the top of the card: the longest capitalized word,
 * ignoring the "Evolves from X" line. Returns one word ("Charizard" for "Charizard ex"); ranking handles the rest.
 * @param {string} text
 * @returns {string|null}
 */
export function parseName(text) {
  if (!text) return null;
  const cleaned = text.replace(/evolves\s+from\s+\S+/gi, ' ');
  const words = cleaned.match(/[A-ZÀ-Þ][a-zß-ÿ'’.\-]{2,}/g) || [];
  if (!words.length) return null;
  return words.reduce((best, w) => (w.length > best.length ? w : best)).replace(/[.\-'’]+$/, '');
}

function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Set code printed beside the number on newer cards, e.g. "PAL EN 123/193" -> "PAL", "30C EN 023/128" -> "30C". */
export function parseSetCode(text) {
  const m = (text || '').match(/\b([A-Z0-9]{3})\s+EN\b/);
  if (!m || !/[A-Z]/.test(m[1])) return null;
  // OCR reads the zero in "30C" as a letter O.
  return /^\dO[A-Z]$/.test(m[1]) ? m[1].replace('O', '0') : m[1];
}

/** Whether an OCR'd name plausibly names this card. */
export function nameMatches(hint, name) {
  return !!hint && bestWordSimilarity(hint, name) >= 0.6;
}

function bestWordSimilarity(hint, name) {
  const tokens = (hint || '').toLowerCase().match(/[a-zà-ÿ]{3,}/g) || [];
  const words = (name || '').toLowerCase().match(/[a-zà-ÿ]{3,}/g) || [];
  let best = 0;
  for (const t of tokens) for (const w of words) best = Math.max(best, nameSimilarity(t, w));
  return Math.max(best, nameSimilarity(hint, name));
}

export function nameSimilarity(a, b) {
  const x = (a || '').toLowerCase().trim();
  const y = (b || '').toLowerCase().trim();
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/**
 * @param {Array<{name: string, set: {official: number|string}}>} cands
 * @param {{total: string|null, name: string|null}} hint
 */
export function rankCandidates(cands, hint) {
  const total = hint.total ? String(hint.total).replace(/^[A-Z]+/, '') : null;
  const score = (c) => {
    let s = 0;
    if (total && Number(c.set?.official) === Number(total)) s += 2;
    if (hint.setCode && c.set?.code === hint.setCode) s += 3;
    if (hint.name) {
      const sim = bestWordSimilarity(hint.name, c.name);
      if (sim >= 0.6) s += 1 + sim * 0.01;
    }
    return s;
  };
  return cands
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}
