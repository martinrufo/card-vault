import { h, toast } from '../ui/dom.js';
import { centeringRatios } from '../lib/centering.js';
import { requiredLines, isReady, measurement } from '../lib/centerstate.js';
import { detectEdges, grayOf } from '../lib/edges.js';
import { straighten, toCanvas } from '../lib/ocr.js';
import { loadCard } from '../lib/cards.js';
import { getItem, listItems } from '../lib/store.js';
import { saveCenteringMeasurement, checkCenteringMeasurement, centerVariant } from '../lib/centersave.js';
import { itemKey } from '../lib/totals.js';
import { loadImage } from './scan.js';

// Line order follows the 8-line layout common to centering tools: outer/inner per side.
const LINES = [
  { set: 'outer', side: 'left', axis: 'v', label: 'Outer left' },
  { set: 'inner', side: 'left', axis: 'v', label: 'Inner left' },
  { set: 'inner', side: 'right', axis: 'v', label: 'Inner right' },
  { set: 'outer', side: 'right', axis: 'v', label: 'Outer right' },
  { set: 'outer', side: 'top', axis: 'h', label: 'Outer top' },
  { set: 'inner', side: 'top', axis: 'h', label: 'Inner top' },
  { set: 'inner', side: 'bottom', axis: 'h', label: 'Inner bottom' },
  { set: 'outer', side: 'bottom', axis: 'h', label: 'Outer bottom' },
];
const HIT = 26; // px, finger-sized

export async function render(el, params) {
  const sides = { front: null, back: null };
  let side = 'front';
  let selected = 1;
  const view = { s: 1, tx: 0, ty: 0 };

  let owned = false;
  let variant = params.variant || null; // null offline: saving resolves it again
  try {
    const { card } = await loadCard(params.id);
    variant = centerVariant(card, params.variant, await listItems());
    owned = !!(await getItem(itemKey({ cardId: card.id, variant })));
  } catch {
    /* offline: treat as not owned; save will retry the lookup */
  }

  if (window.__lastCapture && window.__lastCaptureFor === params.id) {
    sides.front = await prepare(window.__lastCapture, window.__lastCaptureStraightened === true);
  }

  const stage = h('div', { class: 'center-stage' });
  const cvs = h('canvas');
  stage.append(cvs);
  const empty = h('div', { class: 'empty', style: { position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', gap: '12px' } });
  const fileInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const libInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const readout = h('div', { class: 'readout panel' });
  const nudgeLabel = h('span', { class: 'small', style: { flex: '1', textAlign: 'center' } });
  const segSide = h('div', { class: 'seg', role: 'group', 'aria-label': 'Side' },
    h('button', { type: 'button', onclick: () => switchSide('front') }, 'Front'),
    h('button', { type: 'button', onclick: () => switchSide('back') }, 'Back'));

  const nudge = (d) => {
    const s = sides[side];
    if (!s) return;
    const L = LINES[selected];
    s[L.set][L.side] = clampLine(s, L, s[L.set][L.side] + d);
    confirm(s, selected);
    draw();
  };
  const nudgeBar = h('div', { class: 'row' },
    h('button', { class: 'btn', 'aria-label': 'Previous line', onclick: () => { selected = (selected + 7) % 8; draw(); } }, '‹'),
    h('button', { class: 'btn', 'aria-label': 'Move line back', onclick: () => nudge(-1) }, '−'),
    nudgeLabel,
    h('button', { class: 'btn', 'aria-label': 'Move line forward', onclick: () => nudge(1) }, '+'),
    h('button', { class: 'btn', 'aria-label': 'Next line', onclick: () => { selected = (selected + 1) % 8; draw(); } }, '›'));
  nudgeBar.querySelectorAll('.btn').forEach((b) => Object.assign(b.style, { flex: '0 0 48px', padding: 0 }));

  // A card you're only considering gets its verdict without joining the Vault.
  const checkBtn = h('button', { class: 'btn primary block', hidden: true, onclick: check }, 'Show grading verdict');
  const saveBtn = h('button', { class: 'btn primary block', onclick: save }, 'Save');
  // One screen, no scrolling: the stage takes whatever height is left, so the
  // ratios and Save stay visible while lines are being adjusted. The short
  // version of the instructions is always on the summary line.
  const how = h('details', { class: 'center-how' },
    h('summary', {}, 'Dashed = card edges · solid = inner border · ', h('span', { class: 'how-more' }, 'How it works')),
    h('p', { class: 'muted small' }, 'Drag each line into place, or tap it if it’s already right. Pinch to zoom; − + for fine moves.'));
  el.append(
    h('div', { class: 'center-head' },
      h('button', { class: 'btn ghost', style: { padding: '0 4px', minHeight: '44px' }, onclick: () => history.back() }, '‹ Back'),
      h('h1', {}, 'Centering')),
    how,
    h('div', { class: 'center-main' },
      h('div', { class: 'row' },
        segSide,
        h('button', { class: 'btn', style: { flex: '0 0 auto', padding: '0 12px' }, onclick: () => fileInput.click() }, 'New photo'),
        h('button', { class: 'btn', style: { flex: '0 0 auto', padding: '0 12px' }, onclick: () => libInput.click() }, 'Library')),
      stage, readout, nudgeBar, checkBtn, saveBtn),
    fileInput, libInput);

  for (const inp of [fileInput, libInput]) {
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      inp.value = '';
      if (!f) return;
      empty.textContent = 'Finding the card…';
      try {
        const img = await loadImage(f);
        const raw = toCanvas(img, 1600);
        const flat = await straighten(raw);
        sides[side] = await prepare(flat || raw, !!flat);
        if (!flat) toast("Couldn't find the card edges. Place the lines by hand.");
        fit();
      } catch {
        // An undecodable photo must not leave the stage stuck on "Finding the card…".
        toast("Couldn't open that photo. Try another.");
      }
      draw();
    });
  }

  // ---------- drawing ----------
  const ctx = cvs.getContext('2d');
  let dpr = 1;
  function resize() {
    const r = stage.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    cvs.width = Math.round(r.width * dpr);
    cvs.height = Math.round(r.height * dpr);
  }
  function fit() {
    const s = sides[side];
    if (!s) return;
    const r = stage.getBoundingClientRect();
    view.s = Math.min(r.width / s.canvas.width, r.height / s.canvas.height) * 0.92;
    view.tx = (r.width - s.canvas.width * view.s) / 2;
    view.ty = (r.height - s.canvas.height * view.s) / 2;
  }
  const toScreen = (v, axis) => (axis === 'v' ? v * view.s + view.tx : v * view.s + view.ty);

  function draw() {
    segSide.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent.toLowerCase() === side)));
    const s = sides[side];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    if (!s) {
      empty.replaceChildren(
        h('div', {}, side === 'back' ? 'Optional: photograph the back to check its centering too.' : 'Take a straight-on photo of the card on a plain background.'),
        h('div', { class: 'row', style: { justifyContent: 'center' } },
          h('button', { class: 'btn primary', onclick: () => fileInput.click() }, 'Take photo'),
          h('button', { class: 'btn', onclick: () => libInput.click() }, 'From library')));
      if (!empty.isConnected) stage.append(empty);
      nudgeLabel.textContent = '';
      renderReadout();
      return;
    }
    empty.remove();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(s.canvas, view.tx, view.ty, s.canvas.width * view.s, s.canvas.height * view.s);
    const r = stage.getBoundingClientRect();
    LINES.forEach((L, i) => {
      const pos = toScreen(s[L.set][L.side], L.axis);
      ctx.beginPath();
      ctx.lineWidth = i === selected ? 2.5 : 1.5;
      ctx.setLineDash(L.set === 'outer' ? [6, 5] : []);
      ctx.strokeStyle = L.axis === 'v' ? (L.set === 'outer' ? '#5ee7ff' : '#00c2ff') : L.set === 'outer' ? '#ffd166' : '#ffb020';
      if (i === selected) ctx.shadowColor = '#000', (ctx.shadowBlur = 4);
      if (L.axis === 'v') {
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, r.height);
      } else {
        ctx.moveTo(0, pos);
        ctx.lineTo(r.width, pos);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    });
    ctx.setLineDash([]);
    nudgeLabel.textContent = LINES[selected].label;
    renderReadout();
  }

  function renderReadout() {
    const m = measurement(sides);
    const curSide = sides[side];
    const cur = curSide && centeringRatios(curSide.outer, curSide.inner);
    const cell = (val, lbl) => h('div', {}, h('div', { class: 'r-val num' }, val), h('div', { class: 'r-lbl' }, lbl));
    const need = curSide ? requiredLines() : [];
    const done = curSide ? need.filter((i) => curSide.confirmed.has(i)).length : 0;
    readout.replaceChildren(
      cell(cur ? cur.lr.join('/') : '–', 'Left / Right'),
      cell(cur ? cur.tb.join('/') : '–', 'Top / Bottom'),
      curSide && !isReady(curSide)
        ? cell(`${done}/${need.length}`, 'Lines checked')
        : cell(m ? `PSA ${m.ceiling}` : '–', m?.back ? 'Max (front+back)' : 'Max grade'));
    saveBtn.disabled = !m;
    checkBtn.hidden = owned || !m;
    saveBtn.classList.toggle('primary', checkBtn.hidden);
    const frontNeed = requiredLines().length;
    saveBtn.textContent = !m ? `Check all ${frontNeed} lines on the front to save` : owned ? 'Save to this card' : 'Add to Vault & save';
  }

  function switchSide(s) {
    side = s;
    userView = false;
    fit();
    draw();
  }

  // ---------- touch ----------
  const pointers = new Map();
  let gesture = null;
  stage.addEventListener('pointerdown', (e) => {
    if (!sides[side]) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pt(e));
    startGesture();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pt(e));
    moveGesture();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    startGesture();
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);

  function pt(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function startGesture() {
    const ps = [...pointers.values()];
    if (ps.length === 0) return (gesture = null);
    if (ps.length >= 2) {
      userView = true;
      const [a, b] = ps;
      gesture = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...view } };
      return;
    }
    const p = ps[0];
    const s = sides[side];
    let hit = -1;
    let bestD = HIT;
    LINES.forEach((L, i) => {
      const d = Math.abs((L.axis === 'v' ? p.x : p.y) - toScreen(s[L.set][L.side], L.axis));
      if (d < bestD || (d === bestD && i === selected)) {
        bestD = d;
        hit = i;
      }
    });
    if (hit >= 0) {
      selected = hit;
      confirm(s, hit);
      gesture = { type: 'line', i: hit };
      draw();
    } else {
      userView = true;
      gesture = { type: 'pan', p0: p, v0: { ...view } };
    }
  }

  function moveGesture() {
    if (!gesture) return;
    const ps = [...pointers.values()];
    const s = sides[side];
    if (gesture.type === 'line' && ps[0]) {
      const L = LINES[gesture.i];
      const screen = L.axis === 'v' ? ps[0].x : ps[0].y;
      const v = (screen - (L.axis === 'v' ? view.tx : view.ty)) / view.s;
      s[L.set][L.side] = clampLine(s, L, Math.round(v * 2) / 2);
    } else if (gesture.type === 'pan' && ps[0]) {
      view.tx = gesture.v0.tx + ps[0].x - gesture.p0.x;
      view.ty = gesture.v0.ty + ps[0].y - gesture.p0.y;
    } else if (gesture.type === 'pinch' && ps.length >= 2) {
      const [a, b] = ps;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const { v0, m0, d0 } = gesture;
      const s1 = Math.min(40, Math.max(0.2, v0.s * (d / d0)));
      // keep the image point under the starting midpoint under the current midpoint
      const ix = (m0.x - v0.tx) / v0.s;
      const iy = (m0.y - v0.ty) / v0.s;
      view.s = s1;
      view.tx = m.x - ix * s1;
      view.ty = m.y - iy * s1;
    }
    draw();
  }

  stage.addEventListener('dblclick', () => {
    userView = false;
    fit();
    draw();
  });

  // ---------- save ----------
  const centeringOf = (m) => ({ ...m, thumb: thumbOf(sides.front.canvas), measuredAt: new Date().toISOString() });

  // Go back to the card page rather than pushing a new entry, so Back afterwards doesn't reopen centering.
  function backToCard({ cardId, variant }) {
    const cardHash = `#/card/${encodeURIComponent(cardId)}`;
    if ((window.__prevHash || '').startsWith(cardHash)) history.back();
    else location.replace(`${cardHash}?variant=${encodeURIComponent(variant)}`);
  }

  async function check() {
    const m = measurement(sides);
    if (!m) return;
    checkBtn.disabled = true;
    try {
      const result = await checkCenteringMeasurement({ cardId: params.id, variant, centering: centeringOf(m) });
      toast('Not saved · just checking');
      backToCard(result);
    } catch (e) {
      checkBtn.disabled = false;
      toast(e?.offline ? "Couldn't reach the card database" : "Couldn't show the verdict");
    }
  }

  async function save() {
    const m = measurement(sides);
    if (!m) return;
    saveBtn.disabled = true;
    try {
      const result = await saveCenteringMeasurement({ cardId: params.id, variant, centering: centeringOf(m) });
      toast(result.added ? 'Added to Vault · centering saved' : 'Centering saved');
      backToCard(result);
    } catch (e) {
      saveBtn.disabled = false;
      toast(e?.offline ? "Couldn't reach the card database" : "Couldn't save");
    }
  }

  let userView = false;
  const onResize = () => {
    resize();
    if (!userView) fit();
    draw();
  };
  window.addEventListener('resize', onResize);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  ro?.observe(stage);
  requestAnimationFrame(onResize);
  return () => {
    window.removeEventListener('resize', onResize);
    ro?.disconnect();
  };
}

/** Wrap a card image with starting guide positions. */
async function prepare(canvas, straightened) {
  const c = toCanvas(canvas, 1400);
  const w = c.width;
  const h = c.height;
  if (straightened) {
    const { outer, inner } = detectEdges(grayOf(c), w, h);
    return { canvas: c, outer, inner, confirmed: new Set(), straightened: true };
  }
  const ox = Math.round(w * 0.08);
  const oy = Math.round(h * 0.08);
  return {
    canvas: c,
    confirmed: new Set(),
    straightened: false,
    outer: { left: ox, right: w - ox, top: oy, bottom: h - oy },
    inner: { left: ox + Math.round(w * 0.04), right: w - ox - Math.round(w * 0.04), top: oy + Math.round(h * 0.03), bottom: h - oy - Math.round(h * 0.03) },
  };
}

// Guides start as guesses; the ones requiredLines() names must be touched before a grade counts.
function confirm(s, i) {
  s.confirmed.add(i);
}

function clampLine(s, L, v) {
  const max = L.axis === 'v' ? s.canvas.width : s.canvas.height;
  return Math.max(0, Math.min(max, v));
}

function thumbOf(canvas) {
  const w = 200;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.round((canvas.height / canvas.width) * w);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
