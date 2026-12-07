// A small, lighting-tolerant fingerprint of a card's face, used to match a photo
// against the prebuilt index of every card's artwork. Pure: works the same in the
// browser (from a canvas) and in Node (from sharp's raw pixels) so build and phone agree.

export const FP = { gw: 12, gh: 16, cw: 3, ch: 4, dims: 216 };

const INSET = 0.04; // ignore the outer 4%: edges are where crops and sleeves disagree
const LUM_N = FP.gw * FP.gh; // 192
const LUM_CLAMP = 4;
const LUM_SCALE = 31;

/** Average each channel over a grid of cells inside the inset rectangle. */
function grid(rgba, width, height, gw, gh) {
  const x0 = Math.round(width * INSET), y0 = Math.round(height * INSET);
  const iw = Math.max(1, width - 2 * x0), ih = Math.max(1, height - 2 * y0);
  const cells = new Float64Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) {
    const ya = y0 + Math.floor((gy * ih) / gh), yb = Math.max(ya + 1, y0 + Math.floor(((gy + 1) * ih) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const xa = x0 + Math.floor((gx * iw) / gw), xb = Math.max(xa + 1, x0 + Math.floor(((gx + 1) * iw) / gw));
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = ya; y < yb && y < height; y++) {
        let i = (y * width + xa) * 4;
        for (let x = xa; x < xb && x < width; x++, i += 4) {
          r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
        }
      }
      const c = (gy * gw + gx) * 3;
      n = n || 1;
      cells[c] = r / n; cells[c + 1] = g / n; cells[c + 2] = b / n;
    }
  }
  return cells;
}

const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const clampI8 = (v) => Math.max(-128, Math.min(127, Math.round(v)));

/**
 * @param {Uint8ClampedArray|Uint8Array} rgba  RGBA pixels, row-major
 * @returns {Int8Array} FP.dims values: 192 luminance, then 24 opponent-colour
 */
export function fingerprint(rgba, width, height) {
  const out = new Int8Array(FP.dims);

  const L = grid(rgba, width, height, FP.gw, FP.gh);
  const lv = new Float64Array(LUM_N);
  let mean = 0;
  for (let i = 0; i < LUM_N; i++) mean += lv[i] = lum(L[i * 3], L[i * 3 + 1], L[i * 3 + 2]);
  mean /= LUM_N;
  let varSum = 0;
  for (let i = 0; i < LUM_N; i++) varSum += (lv[i] - mean) ** 2;
  const sd = Math.sqrt(varSum / LUM_N);
  for (let i = 0; i < LUM_N; i++) {
    const z = sd > 1e-6 ? (lv[i] - mean) / sd : 0;
    out[i] = Math.round(Math.max(-LUM_CLAMP, Math.min(LUM_CLAMP, z)) * LUM_SCALE);
  }

  // Colour, normalised by overall brightness so a dim photo keeps its hue signal.
  const C = grid(rgba, width, height, FP.cw, FP.ch);
  const scale = 64 / (mean + 1);
  for (let i = 0; i < FP.cw * FP.ch; i++) {
    const r = C[i * 3], g = C[i * 3 + 1], b = C[i * 3 + 2];
    out[LUM_N + i * 2] = clampI8((r - g) * scale);
    out[LUM_N + i * 2 + 1] = clampI8(((r + g) / 2 - b) * scale);
  }
  return out;
}

const W_LUM = 0.85;
const CHROMA_RANGE = 64; // RMS chroma difference that counts as "completely different"

/** Higher is more alike; 1 for identical fingerprints, never above 1. */
export function similarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < LUM_N; i++) {
    dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
  }
  const corr = na && nb ? dot / Math.sqrt(na * nb) : na === nb ? 1 : 0;

  let sq = 0;
  const n = FP.dims - LUM_N;
  for (let i = LUM_N; i < FP.dims; i++) sq += (a[i] - b[i]) ** 2;
  const chroma = 1 - Math.min(1, Math.sqrt(sq / n) / CHROMA_RANGE);

  return Math.min(1, W_LUM * corr + (1 - W_LUM) * chroma);
}
