// Suggest guide positions on a straightened card photo.
// Outer edges: the strongest brightness step in the outer few percent. Inner edges: the strongest step in a
// narrow band just inside each outer edge (card borders are ~3-8% of the card), so art details aren't picked.

const MIN_STEP = 12; // mean gray-level step needed to trust an inner edge
const MIN_OUTER_STEP = 60; // card vs visible background; weaker steps are print inside the border

/**
 * @param {Uint8ClampedArray} gray w*h grayscale
 * @param {number} w
 * @param {number} h
 * @returns {{outer: Edges, inner: Edges}} pixel positions
 * @typedef {{left: number, right: number, top: number, bottom: number}} Edges
 */
export function detectEdges(gray, w, h) {
  const px = (x, y) => gray[y * w + x];
  const ya = Math.round(h * 0.2);
  const yb = Math.round(h * 0.8);
  const xa = Math.round(w * 0.2);
  const xb = Math.round(w * 0.8);
  const col = (x) => {
    let s = 0;
    for (let y = ya; y < yb; y++) s += Math.abs(px(x + 1, y) - px(x - 1, y));
    return s / (yb - ya);
  };
  const row = (y) => {
    let s = 0;
    for (let x = xa; x < xb; x++) s += Math.abs(px(x, y + 1) - px(x, y - 1));
    return s / (xb - xa);
  };
  // Strongest step in [from, to] (inclusive), scanning in the given direction so ties go to the first seen.
  const peak = (from, to, score, fallback, max, minStep = MIN_STEP) => {
    const step = from <= to ? 1 : -1;
    let pos = fallback;
    let val = minStep;
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
      if (i < 1 || i > max - 2) continue;
      const v = score(i);
      if (v > val) {
        val = v;
        pos = i;
      }
    }
    return pos;
  };

  const outer = {
    left: peak(1, Math.round(w * 0.05), col, 0, w, MIN_OUTER_STEP),
    right: peak(w - 2, Math.round(w * 0.95), col, w, w, MIN_OUTER_STEP),
    top: peak(1, Math.round(h * 0.05), row, 0, h, MIN_OUTER_STEP),
    bottom: peak(h - 2, Math.round(h * 0.95), row, h, h, MIN_OUTER_STEP),
  };
  const bx = (f) => Math.round(w * f);
  const by = (f) => Math.round(h * f);
  const inner = {
    left: peak(outer.left + bx(0.012), outer.left + bx(0.1), col, outer.left + bx(0.045), w),
    right: peak(outer.right - bx(0.012), outer.right - bx(0.1), col, outer.right - bx(0.045), w),
    top: peak(outer.top + by(0.012), outer.top + by(0.08), row, outer.top + by(0.035), h),
    bottom: peak(outer.bottom - by(0.012), outer.bottom - by(0.08), row, outer.bottom - by(0.035), h),
  };
  return { outer, inner };
}

/** Grayscale pixels of a canvas. */
export function grayOf(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const g = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return g;
}
