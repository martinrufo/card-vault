// Development only (#/dev/accuracy): run the recognizer over labelled photos and report accuracy,
// speed, and the lowest picture thresholds that never call a wrong card "high".
// Photos: public/__test/labels.json (make it with `node scripts/make-test-photos.mjs`).
import { h } from '../ui/dom.js';
import { toCanvas, straighten } from '../lib/ocr.js';
import { recognize } from './scan.js';

const load = (src) => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => rej(new Error(`Can't load ${src}`));
  i.src = src;
});

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '–');
const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/** Lowest {high, margin} (high first) at which no wrong picture match would count as high. */
export function suggestThresholds(rows) {
  const pics = rows.filter((r) => r.picture);
  let best = null;
  for (let high = 0.7; high <= 0.991; high += 0.01) {
    for (let margin = 0; margin <= 0.201; margin += 0.01) {
      const flagged = pics.filter((r) => r.picture.score >= high && r.picture.margin >= margin);
      if (flagged.some((r) => r.picture.id !== r.expected)) continue;
      const covered = flagged.length;
      if (!best || covered > best.covered) best = { high: +high.toFixed(2), margin: +margin.toFixed(2), covered };
      break; // larger margins at this high only cover fewer
    }
  }
  return best;
}

export async function render(el) {
  const status = h('p', { class: 'muted' }, 'Loading labels…');
  const summary = h('div', { class: 'card stack' });
  const table = h('table', { class: 'acc' });
  el.append(h('h1', {}, 'Scan accuracy'), status, summary, table);

  let labels;
  try {
    labels = await (await fetch('__test/labels.json', { cache: 'no-store' })).json();
  } catch {
    status.textContent = 'No public/__test/labels.json. Run: node scripts/make-test-photos.mjs';
    return;
  }
  let alive = true;
  const rows = [];
  const entries = Object.entries(labels);
  table.append(h('tr', {}, ...['File', 'Expected', 'Got', 'Conf.', 'Pic score', 'Margin', 'ms'].map((t) => h('th', {}, t))));

  for (const [file, expected] of entries) {
    if (!alive) return;
    status.textContent = `Scanning ${rows.length + 1} of ${entries.length}…`;
    const row = { file, expected, got: null, confidence: null, score: null, ms: null, picture: null };
    try {
      const c = toCanvas(await load(`__test/${file}`), 1600);
      let r;
      let t;
      // TCGdex has short outages; retry so a network blip isn't scored as a misread.
      for (let attempt = 1; ; attempt++) {
        t = performance.now();
        try {
          const straightened = await straighten(c);
          r = await recognize(straightened || c, c);
          break;
        } catch (e) {
          if (!e?.offline || attempt >= 4) throw e;
          await new Promise((res) => setTimeout(res, 2000 * attempt));
        }
      }
      row.ms = Math.round(performance.now() - t);
      row.got = r.cands[0]?.id ?? null;
      row.confidence = r.confidence;
      row.picture = r.picture;
      row.score = r.picture?.score ?? null;
    } catch (e) {
      row.got = `error: ${e.message}`;
      row.error = true;
    }
    rows.push(row);
    const ok = row.got === expected;
    table.append(h('tr', { class: ok ? 'ok' : 'bad' },
      h('td', {}, h('a', { href: `__test/${file}`, target: '_blank' }, file)), h('td', {}, expected), h('td', {}, row.got ?? '—'),
      h('td', {}, row.confidence ?? '—'), h('td', {}, row.score?.toFixed(3) ?? '—'), h('td', {}, row.picture?.margin.toFixed(3) ?? '—'), h('td', {}, row.ms ?? '—')));
  }

  const errors = rows.filter((r) => r.error).length;
  const scored = rows.filter((r) => !r.error);
  const correct = scored.filter((r) => r.got === r.expected).length;
  const picCorrect = scored.filter((r) => r.picture?.id === r.expected).length;
  const high = rows.filter((r) => r.confidence === 'high');
  const highOk = high.filter((r) => r.got === r.expected).length;
  const ms = rows.map((r) => r.ms).filter((x) => x != null);
  const t = suggestThresholds(rows);
  const report = {
    photos: rows.length, errors, top1: pct(correct, scored.length), pictureTop1: pct(picCorrect, scored.length), highAccuracy: pct(highOk, high.length), high: high.length,
    wrongButHigh: high.length - highOk, medianMs: quantile(ms, 0.5), p90Ms: quantile(ms, 0.9), suggested: t,
  };
  window.__accuracy = { report, rows };
  status.textContent = 'Done.';
  summary.replaceChildren(
    h('div', { class: 'kv' }, h('span', {}, 'Top-1 accuracy'), h('b', {}, `${report.top1} (${correct}/${scored.length})`)),
    h('div', { class: 'kv' }, h('span', {}, 'Picture alone'), h('b', {}, `${report.pictureTop1}`)),
    h('div', { class: 'kv' }, h('span', {}, 'Network errors (not scored)'), h('b', {}, String(errors))),
    h('div', { class: 'kv' }, h('span', {}, 'Accuracy when “high”'), h('b', {}, `${report.highAccuracy} of ${high.length}`)),
    h('div', { class: 'kv' }, h('span', {}, 'Wrong but “high”'), h('b', {}, String(report.wrongButHigh))),
    h('div', { class: 'kv' }, h('span', {}, 'Median / p90'), h('b', {}, `${report.medianMs} ms / ${report.p90Ms} ms`)),
    h('div', { class: 'kv' }, h('span', {}, 'Suggested thresholds'), h('b', {}, t ? `high ${t.high}, margin ${t.margin} (covers ${t.covered})` : '—')));
  return () => { alive = false; };
}
