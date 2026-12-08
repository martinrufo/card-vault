// Price history line chart with range chips (1W, 1M, 3M, 1Y, All).
import { h, usd } from './dom.js';

export const RANGES = { '1W': 7, '1M': 30, '3M': 91, '1Y': 365, All: Infinity };
const DAY_MS = 24 * 3600 * 1000;
const dayOf = (d) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;
const SVG = 'http://www.w3.org/2000/svg';
const W = 300;
const H = 110;

/** Points in the last `range` calendar days (today included), with missing prices left out. */
export function inRange({ dates, cents }, range, today) {
  const t = dayOf(today);
  const days = RANGES[range];
  const out = [];
  dates.forEach((d, i) => {
    const age = t - dayOf(d);
    if (cents[i] != null && age >= 0 && age < days) out.push({ date: d, cents: cents[i] });
  });
  return out;
}

const r1 = (n) => Number(n.toFixed(1));

/** SVG path data: x by date, y between the lowest and highest price (mid-height when flat). */
export function linePath(points, width, height, pad = 4) {
  if (!points.length) return '';
  const d0 = dayOf(points[0].date);
  const span = dayOf(points[points.length - 1].date) - d0;
  const lo = Math.min(...points.map((p) => p.cents));
  const hi = Math.max(...points.map((p) => p.cents));
  return points.map((p, i) => {
    const x = span ? pad + ((dayOf(p.date) - d0) / span) * (width - 2 * pad) : pad;
    const y = hi === lo ? height / 2 : pad + ((hi - p.cents) / (hi - lo)) * (height - 2 * pad);
    return `${i ? 'L' : 'M'}${r1(x)},${r1(y)}`;
  }).join('');
}

/** Last minus first, in cents and percent (null pct from zero); null with fewer than 2 points. */
export function changeOver(points) {
  if (points.length < 2) return null;
  const a = points[0].cents;
  const b = points[points.length - 1].cents;
  return { cents: b - a, pct: a ? Math.round(((b - a) / a) * 100) : null };
}

const signed = (c) => `${c.cents < 0 ? '−' : '+'}${usd(Math.abs(c.cents) / 100)}${c.pct == null ? '' : ` (${c.pct < 0 ? '−' : '+'}${Math.abs(c.pct)}%)`}`;

/** The chart block for one product version's {dates, cents}. */
export function chart(series, { today, initial = '3M' } = {}) {
  const el = h('div', { class: 'chart' });
  if (!series.dates.length) {
    el.append(h('p', { class: 'muted small' }, 'No price history for this version'));
    return el;
  }
  let range = initial;
  const chips = h('div', { class: 'seg', role: 'group', 'aria-label': 'Chart range' },
    Object.keys(RANGES).map((k) => h('button', { type: 'button', 'data-k': k, onclick: () => { range = k; paint(); } }, k)));
  const body = h('div', { class: 'chart-body' });
  el.append(body, chips);

  function paint() {
    chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === range)));
    const pts = inRange(series, range, today);
    const change = changeOver(pts);
    if (!change) {
      body.replaceChildren(h('p', { class: 'muted small chart-empty' }, 'Not enough history yet'));
      return;
    }
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Price over ${range}: ${usd(pts[0].cents / 100)} to ${usd(pts[pts.length - 1].cents / 100)}`);
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', linePath(pts, W, H));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', change.cents < 0 ? 'var(--bad)' : 'var(--accent)');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    body.replaceChildren(
      h('div', { class: `chart-change num ${change.cents < 0 ? 'down' : 'up'}` }, `${signed(change)} · ${range}`),
      svg);
  }
  paint();
  return el;
}
