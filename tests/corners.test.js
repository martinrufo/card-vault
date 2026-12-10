import { describe, it, expect } from 'vitest';
import { quadFromContour, isCardQuad, quadArea } from '../src/lib/corners.js';

const RATIO = 63 / 88;

// Sample points along a polygon's edges, like a contour outline would give.
function outline(pts, step = 7) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let j = 0; j < n; j++) out.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
  }
  return out;
}

const near = (p, x, y, tol = 3) => Math.abs(p.x - x) <= tol && Math.abs(p.y - y) <= tol;

describe('quadFromContour', () => {
  it('finds the corners of a head-on card', () => {
    const q = quadFromContour(outline([
      { x: 150, y: 260 }, { x: 1050, y: 260 }, { x: 1050, y: 1517 }, { x: 150, y: 1517 },
    ]));
    expect(near(q.topLeftCorner, 150, 260)).toBe(true);
    expect(near(q.topRightCorner, 1050, 260)).toBe(true);
    expect(near(q.bottomRightCorner, 1050, 1517)).toBe(true);
    expect(near(q.bottomLeftCorner, 150, 1517)).toBe(true);
  });

  it('finds the corners of a rotated card', () => {
    const cx = 600, cy = 800, w = 630, h = 880, t = (25 * Math.PI) / 180;
    const rot = (x, y) => ({ x: cx + x * Math.cos(t) - y * Math.sin(t), y: cy + x * Math.sin(t) + y * Math.cos(t) });
    const corners = [rot(-w/2, -h/2), rot(w/2, -h/2), rot(w/2, h/2), rot(-w/2, h/2)];
    const q = quadFromContour(outline(corners));
    expect(near(q.topLeftCorner, corners[0].x, corners[0].y)).toBe(true);
    expect(near(q.topRightCorner, corners[1].x, corners[1].y)).toBe(true);
    expect(near(q.bottomRightCorner, corners[2].x, corners[2].y)).toBe(true);
    expect(near(q.bottomLeftCorner, corners[3].x, corners[3].y)).toBe(true);
  });

  it('is not fooled by a shadow tail on one side', () => {
    // Card outline plus a triangular shadow sticking out of the bottom-right.
    const pts = outline([
      { x: 150, y: 260 }, { x: 1050, y: 260 }, { x: 1050, y: 1517 },
      { x: 1180, y: 1620 }, { x: 150, y: 1517 },
    ]);
    const q = quadFromContour(pts);
    // The shadow tip may replace the bottom-right corner, but the other three stay put —
    // and isCardQuad (below) is what keeps such a quad from being warped at all.
    expect(near(q.topLeftCorner, 150, 260)).toBe(true);
    expect(near(q.topRightCorner, 1050, 260)).toBe(true);
    expect(near(q.bottomLeftCorner, 150, 1517)).toBe(true);
  });
});

describe('isCardQuad', () => {
  const card = {
    topLeftCorner: { x: 150, y: 260 },
    topRightCorner: { x: 1050, y: 260 },
    bottomRightCorner: { x: 1050, y: 1517 },
    bottomLeftCorner: { x: 150, y: 1517 },
  };

  it('accepts a head-on card outline', () => {
    expect(isCardQuad(card, quadArea(card), RATIO)).toBe(true);
  });

  it('accepts a perspective-tilted card', () => {
    const tilted = {
      topLeftCorner: { x: 260, y: 200 },
      topRightCorner: { x: 940, y: 200 },
      bottomRightCorner: { x: 1050, y: 1450 },
      bottomLeftCorner: { x: 150, y: 1450 },
    };
    expect(isCardQuad(tilted, quadArea(tilted) * 0.98, RATIO)).toBe(true);
  });

  it('rejects the lopsided quad that slants a head-on photo', () => {
    // Top-left pulled out to the table edge, other corners on the card: warping this
    // onto a card rectangle squishes and slants the card.
    const lopsided = {
      topLeftCorner: { x: 0, y: 40 },
      topRightCorner: { x: 1050, y: 260 },
      bottomRightCorner: { x: 1050, y: 1517 },
      bottomLeftCorner: { x: 20, y: 1560 },
    };
    expect(isCardQuad(lopsided, quadArea(card), RATIO)).toBe(false);
  });

  it('rejects a blob whose outline does not fill its quad', () => {
    expect(isCardQuad(card, quadArea(card) * 0.5, RATIO)).toBe(false);
  });

  it('rejects a landscape art box', () => {
    const art = {
      topLeftCorner: { x: 200, y: 400 },
      topRightCorner: { x: 1000, y: 400 },
      bottomRightCorner: { x: 1000, y: 990 },
      bottomLeftCorner: { x: 200, y: 990 },
    };
    expect(isCardQuad(art, quadArea(art), RATIO)).toBe(false);
  });

  it('rejects the whole-photo outline from a wood-table shot', () => {
    // Martin's Charizard photo at 1200x1600: the largest contour was the table reaching the
    // frame edges (90.7% of the image), corners on the image corners, w/h 0.786. Warping it
    // squished the whole photo into a card rectangle in the centering view.
    const wholePhoto = {
      topLeftCorner: { x: 0, y: 4 },
      topRightCorner: { x: 1199, y: 0 },
      bottomRightCorner: { x: 1199, y: 1530 },
      bottomLeftCorner: { x: 0, y: 1526 },
    };
    expect(isCardQuad(wholePhoto, 1741013, RATIO, 1200, 1600)).toBe(false);
  });

  it('accepts a card filling a scan crop with its margin', () => {
    // captureFrame keeps ~6% margin around the frame: card quad ~85% of a card-shaped crop,
    // corners inset from every edge.
    const crop = {
      topLeftCorner: { x: 48, y: 67 },
      topRightCorner: { x: 852, y: 67 },
      bottomRightCorner: { x: 852, y: 1190 },
      bottomLeftCorner: { x: 48, y: 1190 },
    };
    expect(isCardQuad(crop, quadArea(crop), RATIO, 900, 1257)).toBe(true);
  });
});
