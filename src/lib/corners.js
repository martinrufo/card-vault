// Card-corner extraction from a contour outline.
//
// jscanify's getCornerPoints picks the farthest contour point in each quadrant around the
// contour's centre. When the largest contour isn't exactly the card — wood grain, a shadow,
// glare merging into the outline — a quadrant's farthest point lands on table or shadow, and
// the perspective warp maps that lopsided quad onto a card rectangle: the straight-on photo
// comes out slanted and squished in the centering view. Instead: convex hull, simplify to
// four corners, order them, and only accept quads that actually look like a card.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Monotone-chain convex hull. Points are {x, y}; returns hull vertices in order (no repeat). */
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const uniq = pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
  if (uniq.length < 3) return uniq;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(uniq), ...half([...uniq].reverse())];
}

/** Reduce a convex polygon to 4 vertices by repeatedly dropping the one whose removal loses least area. */
export function simplifyToQuad(hull) {
  const pts = [...hull];
  while (pts.length > 4) {
    let worst = 0;
    let worstArea = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
      if (area < worstArea) {
        worstArea = area;
        worst = i;
      }
    }
    pts.splice(worst, 1);
  }
  return pts;
}

/** Order 4 points as top-left, top-right, bottom-right, bottom-left (image coords, y down). */
export function orderQuad(points) {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  // Polar angle around the centroid; in y-down coords ascending atan2 walks clockwise on screen.
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // Rotate so it starts at the top-left-most corner (smallest x + y).
  let start = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i;
  }
  const [tl, tr, br, bl] = [...sorted.slice(start), ...sorted.slice(0, start)];
  return { topLeftCorner: tl, topRightCorner: tr, bottomRightCorner: br, bottomLeftCorner: bl };
}

/** Four ordered corners for a contour's outline points, or null if there aren't enough. */
export function quadFromContour(points) {
  if (!points || points.length < 4) return null;
  const hull = convexHull(points);
  if (hull.length < 4) return null;
  return orderQuad(simplifyToQuad(hull));
}

export function quadArea(c) {
  const pts = [c.topLeftCorner, c.topRightCorner, c.bottomRightCorner, c.bottomLeftCorner];
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

function interiorAngle(prev, p, next) {
  const v1 = { x: prev.x - p.x, y: prev.y - p.y };
  const v2 = { x: next.x - p.x, y: next.y - p.y };
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/**
 * Does this quad look like a card outline rather than a table/shadow blob?
 * contourArea is the area inside the original contour: a card outline fills its quad
 * (rectangularity near 1); a blob that merely has four extreme points does not.
 */
export function isCardQuad(corners, contourArea, ratio, imgW, imgH) {
  const { topLeftCorner: tl, topRightCorner: tr, bottomRightCorner: br, bottomLeftCorner: bl } = corners;
  const top = dist(tl, tr);
  const bottom = dist(bl, br);
  const left = dist(tl, bl);
  const right = dist(tr, br);
  const w = (top + bottom) / 2;
  const h = (left + right) / 2;
  if (!(w > 0) || !(h > 0)) return false;
  // Max sides, not averages: perspective foreshortens the far edge, so averages
  // read too narrow on a legitimately tilted card.
  if (Math.abs(Math.max(top, bottom) / Math.max(left, right) - ratio) > 0.07) return false;
  // Opposite sides of a photographed rectangle stay within perspective reason.
  if (Math.min(top, bottom) / Math.max(top, bottom) < 0.55) return false;
  if (Math.min(left, right) / Math.max(left, right) < 0.55) return false;
  const pts = [tl, tr, br, bl];
  for (let i = 0; i < 4; i++) {
    const angle = interiorAngle(pts[(i + 3) % 4], pts[i], pts[(i + 1) % 4]);
    if (angle < 60 || angle > 120) return false;
  }
  const area = quadArea(corners);
  if (!(area > 0) || !(contourArea > 0)) return false;
  const rectangularity = contourArea / area;
  if (rectangularity < 0.82 || rectangularity > 1.05) return false;
  if (imgW > 0 && imgH > 0) {
    // A quad covering (nearly) the whole photo is the table/background outline, not the card:
    // warping it onto a card rectangle squishes the entire photo. The scan crop always keeps
    // a margin around the card, so a real card quad never fills the frame edge to edge.
    if (area > 0.88 * imgW * imgH) return false;
    const pts = [tl, tr, br, bl];
    const touching = pts.filter(
      (p) => p.x <= imgW * 0.005 || p.x >= imgW * 0.995 || p.y <= imgH * 0.005 || p.y >= imgH * 0.995,
    ).length;
    if (touching >= 3) return false;
  }
  return true;
}
