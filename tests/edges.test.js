import { describe, it, expect } from 'vitest';
import { detectEdges } from '../src/lib/edges.js';

// Synthetic straightened photo: dark background margin, light border, mid-tone print box with strong inner detail.
function card(w, h, cardBox, printBox, innerDetailY) {
  const g = new Uint8ClampedArray(w * h).fill(20);
  for (let y = cardBox.top; y < cardBox.bottom; y++) for (let x = cardBox.left; x < cardBox.right; x++) g[y * w + x] = 225;
  for (let y = printBox.top; y < printBox.bottom; y++) for (let x = printBox.left; x < printBox.right; x++) g[y * w + x] = 150;
  // a strong horizontal stripe inside the art (like a name bar) that must not be mistaken for the border
  if (innerDetailY) for (let y = innerDetailY; y < innerDetailY + 6; y++) for (let x = printBox.left; x < printBox.right; x++) g[y * w + x] = 0;
  return g;
}
const near = (a, b) => Math.abs(a - b) <= 1;

describe('detectEdges', () => {
  it('finds card edges and print edges, ignoring stripes inside the art', () => {
    const w = 400;
    const h = 559;
    const cardBox = { left: 4, right: 394, top: 5, bottom: 553 };
    const printBox = { left: 22, right: 380, top: 26, bottom: 532 };
    const e = detectEdges(card(w, h, cardBox, printBox, 60), w, h);
    for (const k of ['left', 'right', 'top', 'bottom']) {
      expect(near(e.outer[k], cardBox[k]), `outer ${k} ${e.outer[k]}`).toBe(true);
      expect(near(e.inner[k], printBox[k]), `inner ${k} ${e.inner[k]}`).toBe(true);
    }
  });
  it('keeps the image edge as the card edge when only a faint line sits inside the border', () => {
    const w = 400;
    const h = 559;
    // card fills the image (good straightening); faint darker line 2% in, print box at 6%
    const g = card(w, h, { left: 0, right: w, top: 0, bottom: h }, { left: 25, right: 375, top: 26, bottom: 533 });
    for (let y = 0; y < h; y++) {
      g[y * w + 9] = 190;
      g[y * w + 10] = 190;
    }
    const e = detectEdges(g, w, h);
    expect(e.outer.left).toBe(0);
    expect(near(e.inner.left, 25)).toBe(true);
  });
  it('falls back to the image edges and a typical border when there are no edges', () => {
    const w = 200;
    const h = 280;
    const e = detectEdges(new Uint8ClampedArray(w * h).fill(128), w, h);
    expect(e.outer).toEqual({ left: 0, right: w, top: 0, bottom: h });
    expect(e.inner).toEqual({ left: Math.round(w * 0.045), right: w - Math.round(w * 0.045), top: Math.round(h * 0.035), bottom: h - Math.round(h * 0.035) });
  });
});
