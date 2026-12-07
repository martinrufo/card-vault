// Which guide lines must the user check before a centering result counts.
// Line indexes follow views/center.js LINES: 0 outer-left, 1 inner-left, 2 inner-right, 3 outer-right,
// 4 outer-top, 5 inner-top, 6 inner-bottom, 7 outer-bottom.
import { centeringRatios, psaCeiling } from './centering.js';

const ALL = [0, 1, 2, 3, 4, 5, 6, 7];

/**
 * Every line, always. Straightening places the card edges well, but a few pixels on one edge
 * is the difference between 55/45 and 50/50, so the user confirms them too.
 */
export function requiredLines() {
  return ALL;
}

export function isReady(side) {
  return !!side && requiredLines(side).every((i) => side.confirmed.has(i));
}

/**
 * The result to save: front required, back only if its lines were checked.
 * @returns {{front: object, back?: object, ceiling: number} | null}
 */
export function measurement(sides) {
  const front = isReady(sides.front) && centeringRatios(sides.front.outer, sides.front.inner);
  if (!front) return null;
  const back = isReady(sides.back) && centeringRatios(sides.back.outer, sides.back.inner);
  return back ? { front, back, ceiling: psaCeiling(front, back) } : { front, ceiling: psaCeiling(front) };
}
