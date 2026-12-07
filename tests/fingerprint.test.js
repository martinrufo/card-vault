import { describe, it, expect } from 'vitest';
import { fingerprint, similarity, FP } from '../src/lib/fingerprint.js';

// Seeded PRNG so every synthetic "card" is reproducible.
function prng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const W = 245, H = 342;

/** Random coloured rectangles on a coloured background: a stand-in for card art. */
function makeCard(seed) {
  const r = prng(seed * 7919 + 13);
  const px = new Uint8ClampedArray(W * H * 4);
  const bg = [r() * 255, r() * 255, r() * 255];
  for (let i = 0; i < W * H; i++) px.set([bg[0], bg[1], bg[2], 255], i * 4);
  for (let k = 0; k < 14; k++) {
    const x0 = Math.floor(r() * W), y0 = Math.floor(r() * H);
    const w = Math.floor(20 + r() * W * 0.5), h = Math.floor(20 + r() * H * 0.5);
    const c = [r() * 255, r() * 255, r() * 255];
    for (let y = y0; y < Math.min(H, y0 + h); y++)
      for (let x = x0; x < Math.min(W, x0 + w); x++) px.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
  }
  return [px, W, H];
}

const img = (seed) => makeCard(seed);
const fp = (im) => fingerprint(...im);

function transform([px, w, h], { gain = 1, offset = 0, tint = [0, 0, 0], shiftX = 0, shiftY = 0, blur = 0 } = {}) {
  const dx = Math.round(shiftX * w), dy = Math.round(shiftY * h);
  let out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.min(w - 1, Math.max(0, x - dx)), sy = Math.min(h - 1, Math.max(0, y - dy));
      const s = (sy * w + sx) * 4, d = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[d + c] = px[s + c] * gain + offset + tint[c];
      out[d + 3] = 255;
    }
  for (let pass = 0; pass < blur; pass++) {
    const src = out;
    out = new Uint8ClampedArray(src.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 3; c++) {
          let sum = 0, n = 0;
          for (let oy = -1; oy <= 1; oy++)
            for (let ox = -1; ox <= 1; ox++) {
              const xx = x + ox, yy = y + oy;
              if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
              sum += src[(yy * w + xx) * 4 + c]; n++;
            }
          out[(y * w + x) * 4 + c] = sum / n;
        }
        out[(y * w + x) * 4 + 3] = 255;
      }
  }
  return [out, w, h];
}

function scaled([px, w, h], nw, nh) {
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      const s = (Math.floor((y * h) / nh) * w + Math.floor((x * w) / nw)) * 4;
      out.set(px.subarray(s, s + 4), (y * nw + x) * 4);
    }
  return [out, nw, nh];
}

const library = new Map();
const libFp = (seed) => {
  if (!library.has(seed)) library.set(seed, fp(img(seed)));
  return library.get(seed);
};

/** 1-based position of the true card when n cards are sorted by similarity to the query. */
function rankOf(query, trueSeed, n) {
  const scores = [];
  for (let s = 1; s <= n; s++) scores.push([s, similarity(query, libFp(s))]);
  scores.sort((a, b) => b[1] - a[1]);
  return scores.findIndex(([s]) => s === trueSeed) + 1;
}

describe('fingerprint', () => {
  it('gives a 216-value fingerprint', () => {
    expect(fingerprint(...img(1)).length).toBe(216);
    expect(FP.dims).toBe(216);
  });
  it('is 1 for identical images', () => expect(similarity(fp(img(1)), fp(img(1)))).toBeCloseTo(1, 6));
  it('is never above 1', () => {
    for (let s = 2; s < 8; s++) expect(similarity(fp(img(1)), fp(img(s)))).toBeLessThanOrEqual(1);
  });
  it('survives lighting changes', () => {
    expect(rankOf(fp(transform(img(7), { gain: 0.7, offset: 20, tint: [8, 0, -8] })), 7, 50)).toBe(1);
  });
  it('survives a small shift and blur', () => {
    expect(rankOf(fp(transform(img(9), { shiftX: 0.02, shiftY: 0.02, blur: 1 })), 9, 50)).toBe(1);
  });
  it('works at a different source size', () => {
    expect(similarity(fp(scaled(img(3), 600, 838)), fp(img(3)))).toBeGreaterThan(0.9);
  });
});
