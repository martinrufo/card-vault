/** @typedef {{left: number, right: number, top: number, bottom: number}} Edges */
/** @typedef {{lr: [number, number], tb: [number, number]}} Ratios */

function split(a, b) {
  if (!(a > 0) || !(b > 0)) return null;
  // One decimal: whole percents would turn 55.4/44.6 into 55/45 and a PSA 10.
  const first = Math.round((a / (a + b)) * 1000) / 10;
  return [first, Math.round((100 - first) * 10) / 10];
}

/**
 * Border ratios from the outer card edges and inner print edges (image px).
 * @param {Edges} outer
 * @param {Edges} inner
 * @returns {Ratios|null} null if any border has zero width
 */
export function centeringRatios(outer, inner) {
  const [oL, oR] = [Math.min(outer.left, outer.right), Math.max(outer.left, outer.right)];
  const [iL, iR] = [Math.min(inner.left, inner.right), Math.max(inner.left, inner.right)];
  const [oT, oB] = [Math.min(outer.top, outer.bottom), Math.max(outer.top, outer.bottom)];
  const [iT, iB] = [Math.min(inner.top, inner.bottom), Math.max(inner.top, inner.bottom)];
  const lr = split(iL - oL, oR - iR);
  const tb = split(iT - oT, oB - iB);
  return lr && tb ? { lr, tb } : null;
}

// PSA centering standards: worst side percentage -> best possible grade.
const FRONT = [[55, 10], [60, 9], [65, 8], [70, 7], [80, 6], [85, 5], [90, 3]];
const BACK = [[75, 10], [90, 9]];

function grade(ratios, table, floor) {
  const worst = Math.max(...ratios.lr, ...ratios.tb);
  for (const [limit, g] of table) if (worst <= limit) return g;
  return floor;
}

/**
 * Best PSA grade the centering allows.
 * @param {Ratios} front
 * @param {Ratios} [back]
 */
export function psaCeiling(front, back) {
  const f = grade(front, FRONT, 2);
  // PSA asks for 90/10 or better on the back at every grade from 2 up.
  return back ? Math.min(f, grade(back, BACK, 1)) : f;
}

const WEAR = { clean: 0, minor: 1, visible: 2 };
/** @param {'clean'|'minor'|'visible'} wear */
export function applyWear(g, wear) {
  return Math.max(1, g - (WEAR[wear] ?? 0));
}
