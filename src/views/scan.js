import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import {
  captureFrame, toCanvas, straighten, recognizeCard, warmUp, loadOpenCV, sharpness, onOcrProgress, isOcrReady,
  cardPixels, cardCrop, readLabel,
} from '../lib/ocr.js';
import { findByNumber, getCard, TcgdexError } from '../lib/tcgdex.js';
import { rankCandidates, nameMatches } from '../lib/parse.js';
import { lookScores, reorderByLook } from '../lib/imagematch.js';
import { fingerprint } from '../lib/fingerprint.js';
import { loadIndex, topMatches, decide, AUTO_ADD_ENABLED } from '../lib/matcher.js';
import { priceFor, defaultVariant, priceVariants, variantLabel } from '../lib/pricing.js';
import { usd, toast } from '../ui/dom.js';
import { frameThumb, createSteadyDetector } from '../lib/steady.js';
import { createSession } from '../lib/scansession.js';
import { addItem, getItem, adjustQty, removeItem, getCachedCard } from '../lib/store.js';
import { itemKey } from '../lib/totals.js';
import { parseSlabLabel } from '../lib/slab.js';
import { createSlabEntry } from '../ui/slabentry.js';
import { clearCardChecks } from '../lib/checking.js';

const MARGIN = 0.06 / 1.12; // captureFrame adds 6% around the frame on each side
// When the card outline wasn't found, the card is somewhere in the middle at an unknown size:
// try a few centred card-shaped crops and keep whichever the index recognises best.
const CROPS = [1, 0.92, 0.85, 0.78, 0.7, 0.62];
const MAX_CANDS = 5;
const READY = 'Fit the card in the frame';
const HOLD = 'Hold a card in the frame';
const TICK_MS = 150;
const UNDO_MS = 4000;
const SLAB_READY = 'Fit the slab in the frame';

const isClassic30 = (card) => card?.set?.id === '30th-c' || card?.id?.startsWith('30th-c-');

/**
 * The Classic Collection counterpart to offer from the match sheet, if any.
 * When the Classic printing is already picked, the target is the first other
 * candidate so the same flag can switch back instead of disappearing.
 */
export function classicPrompt(cands, pick) {
  const classic = cands.find(isClassic30);
  if (!classic) return null;
  if (pick?.id !== classic.id) return { target: classic, classicSelected: false };
  const original = cands.find((c) => c.id !== classic.id);
  return original ? { target: original, classicSelected: true } : null;
}
// Where the card sits inside a slab photo, as fractions of the slab: below the label.
const CARD_WINDOW = [0.08, 0.25, 0.92, 0.95];

/** Read the collector number (and name) with OCR, retrying on the plain crop if straightening misled it. */
async function readText(flat, inner) {
  let read = await recognizeCard(flat);
  if (!read.number && flat !== inner) {
    const plain = await recognizeCard(inner);
    if (plain.number) read = { ...plain, name: plain.name || read.name };
  }
  return read;
}

/** Cards with the number OCR read, ranked by how well name/set agree. */
async function cardsByNumber(read) {
  if (!read.number) return [];
  let cands = rankCandidates(await findByNumber(read.number, read.total, read.name, read.setId), read);
  // A misread total can land on the wrong set: if the name doesn't fit, also look the number up by name.
  if (read.name && !nameMatches(read.name, cands[0]?.name)) {
    const byName = await findByNumber(read.number, null, read.name).catch(() => []);
    const seen = new Set(cands.map((c) => c.id));
    cands = rankCandidates([...cands, ...byName.filter((c) => !seen.has(c.id))], read);
  }
  return cands;
}

/**
 * Identify the card in a photo: artwork fingerprint first, the printed number as confirmation.
 * @param {HTMLCanvasElement} flat  the straightened card, or the plain crop if straightening failed
 * @param {HTMLCanvasElement} inner the plain frame crop
 * @param {{hints?: object[], verify?: boolean}} [opts] hints: cards already known to carry this number
 *   (a slab label); verify: read the number even when the picture alone is sure (needed to add without a tap)
 * @returns {Promise<{cands: object[], confidence: 'high'|'medium'|'low', read: object, picture: {id: string, score: number, margin: number}|null}>}
 */
export async function recognize(flat, inner, { hints = [], verify = false } = {}) {
  const index = await loadIndex();
  let matches = [];
  if (index) {
    const views = flat !== inner ? [flat] : CROPS.map((f) => (f === 1 ? inner : cardCrop(inner, f)));
    for (const v of views) {
      const px = cardPixels(v);
      const m = topMatches(index, fingerprint(px.data, px.width, px.height), MAX_CANDS);
      if (m.length && (!matches.length || m[0].score > matches[0].score)) matches = m;
      // A near-perfect hit won't be beaten by a smaller crop; skip the rest of the fallback search.
      if (m.length && m[0].score >= 0.95) break;
    }
  }

  let decision = decide({ matches, ocrIds: hints.map((c) => c.id) });
  let read = {};
  let byNumber = [];
  if (decision.confidence !== 'high' || (verify && !decision.confirmed)) {
    read = await readText(flat, inner);
    byNumber = await cardsByNumber(read);
    const ocrIds = [...new Set([...hints, ...byNumber].map((c) => c.id))];
    decision = decide({ matches, ocrIds, read });
  }

  const known = new Map([...hints, ...byNumber].map((c) => [c.id, c]));
  const ids = decision.ids.slice(0, MAX_CANDS);
  // Today's saved copy first (works offline for cards already looked at), then the card database.
  const fetchCard = async (id) =>
    known.get(id) || (await getCachedCard(id)) || getCard(id).catch(async () => (await getCachedCard(id, { allowStale: true })) || null);
  let cands = (await Promise.all(ids.map(fetchCard))).filter(Boolean);
  // We know which card it is but couldn't load any details: that's the network, not the photo.
  if (ids.length && !cands.length) throw new TcgdexError("Couldn't reach the card database", { offline: true });
  // Without a picture index (offline, first load failed) fall back to v1's look-alike tie-break.
  if (!index && cands.length > 1) cands = reorderByLook(cands, await lookScores(flat, cands));
  const picture = matches[0] ? { id: matches[0].id, score: matches[0].score, margin: matches[0].score - (matches[1]?.score ?? 0) } : null;
  return { cands, confidence: decision.confidence, confirmed: decision.confirmed, read, picture };
}

export function render(el) {
  const video = h('video', { playsinline: true, muted: true, autoplay: true });
  const frame = h('div', { class: 'frame', 'aria-hidden': 'true' },
    ...['tl', 'tr', 'bl', 'br'].map((k) => h('span', { class: `corner ${k}` })));
  const pill = h('div', { class: 'pill status', role: 'status' }, READY);
  const shutter = h('button', { class: 'shutter', 'aria-label': 'Scan card', disabled: true, onclick: () => capture() });
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const modeBtn = (m, label, disabled = false) =>
    h('button', { type: 'button', 'aria-pressed': String(m === 'one'), disabled, onclick: () => setMode(m) }, label);
  const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Scan mode' },
    modeBtn('one', 'One card'), modeBtn('continuous', 'Continuous'), modeBtn('slab', 'Slab'));
  const shutterRow = h('div', { class: 'shutter-row' },
    h('button', { class: 'alt alt-photo', onclick: () => fileInput.click() }, 'Use a photo'),
    shutter,
    h('a', { class: 'alt', href: '#/search' }, 'Type it'));
  const trayThumbs = h('div', { class: 'tray-thumbs', 'aria-hidden': 'true' });
  const trayText = h('div', { class: 'tray-text' });
  const tray = h('div', { class: 'tray', hidden: true },
    trayThumbs, trayText, h('button', { type: 'button', class: 'pill ok', onclick: () => openReview() }, 'Review'));
  const undoChip = h('button', { type: 'button', class: 'pill undo', hidden: true }, icon('undo', { size: 16 }), 'Undo');
  const controls = h('div', { class: 'controls' }, modes, shutterRow, tray);
  const wrap = h('div', { class: 'scan' }, video, frame, pill, undoChip, controls, fileInput);
  el.append(wrap);

  const setStatus = (text, ok = false) => {
    pill.textContent = text;
    pill.classList.toggle('ok', ok);
    frame.classList.toggle('found', ok);
  };

  let stream = null;
  let starting = false;
  let alive = true;
  let busy = false;
  let sheet = null;
  let frozen = null;
  let cameraMsg = null; // why the camera isn't available, if it isn't
  let mode = 'one'; // 'one' | 'continuous' | 'slab'

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return noCamera('No camera here · use a photo');
    // A second getUserMedia while the first is still pending would leak the first stream.
    if (starting || stream) return;
    starting = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
        audio: false,
      });
      // The user may have left Scan while the permission prompt was up: don't leave the camera on.
      if (!alive) return s.getTracks().forEach((t) => t.stop());
      stopCamera();
      stream = s;
      // iOS ends the track when the phone locks or another app takes the camera.
      s.getVideoTracks().forEach((t) => t.addEventListener('ended', () => { if (stream === s) restartCamera(); }));
      video.srcObject = stream;
      await video.play().catch(() => {});
      cameraMsg = null;
      wrap.classList.remove('no-camera');
      shutter.disabled = false;
      if (!sheet) setStatus(mode === 'continuous' ? HOLD : mode === 'slab' ? SLAB_READY : READY);
    } catch (e) {
      noCamera(e?.name === 'NotAllowedError' ? 'Camera blocked · allow it in Settings or use a photo' : "Couldn't start the camera · use a photo");
    } finally {
      starting = false;
    }
  }

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  let restarting = false;
  async function restartCamera() {
    if (!alive || restarting || document.hidden) return;
    restarting = true;
    stopCamera();
    await startCamera();
    restarting = false;
  }

  const onVisibility = () => {
    if (document.hidden) stopCamera();
    else if (!sheet) restartCamera();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);

  // The message lives in the status pill, so the frame and the controls stay clear.
  function noCamera(msg) {
    cameraMsg = msg;
    wrap.classList.add('no-camera');
    if (!busy && !sheet) setStatus(msg);
    shutter.disabled = true;
  }

  function closeSheet() {
    sheet?.remove();
    sheet = null;
    frozen?.remove();
    frozen = null;
    busy = false;
    controls.hidden = false;
    setStatus(cameraMsg || (mode === 'slab' ? SLAB_READY : READY));
    ensureCamera();
  }

  // The phone may have locked while a sheet was up, which ends the camera track.
  function ensureCamera() {
    if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) restartCamera();
  }

  function showSheet(...children) {
    sheet?.remove();
    sheet = h('div', { class: 'sheet stack', role: 'dialog', 'aria-label': 'Scan result', tabindex: '-1' }, ...children);
    wrap.append(sheet);
    // Move VoiceOver (and keyboard) focus to the result.
    sheet.focus({ preventScroll: true });
  }

  async function capture(fromCanvas = null) {
    if (busy) return;
    if (!fromCanvas && !(video.videoWidth > 0)) return;
    busy = true;
    controls.hidden = true;
    const started = performance.now();

    let raw;
    let inner;
    if (fromCanvas) {
      raw = fromCanvas;
      inner = fromCanvas;
    } else {
      // Take three frames a moment apart and keep the sharpest: one is usually free of hand shake.
      setStatus('Hold steady…');
      let best = -1;
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise((r) => setTimeout(r, 120));
        const c = captureFrame(video, frame);
        const sc = sharpness(c);
        if (sc > best) {
          best = sc;
          raw = c;
        }
      }
      inner = cropFraction(raw, MARGIN);
      frozen = h('canvas', { class: 'freeze' });
      const ctx = frozen.getContext('2d');
      frozen.width = video.videoWidth;
      frozen.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      wrap.insertBefore(frozen, frame);
    }
    setStatus('Looking it up…');

    const status = h('span', {}, 'Looking it up…');
    const bar = h('div', { class: 'progress', hidden: true }, h('div'));
    showSheet(h('div', { class: 'row', style: { justifyContent: 'center', gap: '12px' } }, h('div', { class: 'spinner' }), status), bar);
    const offProgress = onOcrProgress((p) => {
      if (p >= 1 || isOcrReady()) {
        bar.hidden = true;
        status.textContent = 'Reading the number…';
        return;
      }
      bar.hidden = false;
      bar.firstChild.style.width = `${Math.round(p * 100)}%`;
      status.textContent = `Downloading the card reader (one time only) · ${Math.round(p * 100)}%`;
    });

    if (mode === 'slab') return scanSlab(inner, offProgress, started);
    try {
      const straightened = await straighten(raw);
      const flat = straightened || inner;
      window.__lastCapture = toCanvas(flat, 1200);
      // Centering may only auto-place the card edges if the photo really was straightened.
      window.__lastCaptureStraightened = !!straightened;
      // Read the number even when the picture is sure, so the sheet can say whether it was checked.
      const { cands, confidence, read, confirmed } = await recognize(flat, inner, { verify: true });
      offProgress();
      window.__lastScan = { ms: Math.round(performance.now() - started), confidence, ids: cands.map((c) => c.id) };
      if (!alive) return;
      if (!cands.length && read.name) {
        const q = [read.name, read.number].filter(Boolean).join(' ');
        location.hash = `#/search?q=${encodeURIComponent(q)}`;
        return;
      }
      if (!cands.length) return showMiss(read);
      setStatus(`${cands[0].name} · ${confidence === 'low' ? 'best guess' : 'found'}`, confidence !== 'low');
      showMatch(flat, cands, read, confidence, confirmed);
    } catch (e) {
      offProgress();
      if (!alive) return;
      setStatus("Couldn't read it");
      showSheet(
        h('p', { class: 'error' }, e?.ocrLoad
          ? "Couldn't download the card reader. Check your connection and try again; after one download it works offline."
          : e?.offline ? "Couldn't reach the card database." : 'Something went wrong reading the card.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: closeSheet }, 'Try again'), h('a', { class: 'btn', href: '#/search' }, 'Search')));
    }
  }

  function showMiss(read) {
    setStatus("Couldn't read it");
    showSheet(
      h('h2', {}, "Couldn't find this card"),
      h('p', { class: 'muted small' }, 'Hold it flat, fill the frame, and avoid glare on the number in the bottom corner. Sleeves can cause glare.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: closeSheet }, 'Try again'),
        h('a', { class: 'btn', href: `#/search${read.name ? '?q=' + encodeURIComponent(read.name) : ''}` }, 'Search')));
  }

  function showMatch(photo, cands, read, confidence, confirmed) {
    let pick = cands[0];
    const matchImg = h('img', { alt: '' });
    const label = h('div');
    const pc = toCanvas(photo, 600);
    const strip = cands.length > 1
      ? h('div', { class: 'strip', role: 'group', 'aria-label': 'Other matches' },
          cands.map((c) => h('button', { type: 'button', 'aria-pressed': String(c === pick), 'aria-label': `${c.name}, ${c.set?.name}`, onclick: () => select(c) },
            h('img', { src: c.thumb, alt: '' }))))
      : null;
    const classicFlag = h('button', { type: 'button', class: 'classic-flag', hidden: true });
    let classicTarget = null;
    classicFlag.addEventListener('click', () => { if (classicTarget) select(classicTarget); });

    function select(c) {
      pick = c;
      strip?.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(cands[i] === pick)));
      update();
    }

    function update() {
      matchImg.src = pick.image || pick.thumb || '';
      const p = priceFor(pick, defaultVariant(pick));
      label.replaceChildren(
        h('div', { style: { fontWeight: 800, fontSize: '20px', letterSpacing: '-0.01em' } }, pick.name),
        h('div', { class: 'muted small' }, `${pick.set?.name ?? ''} · #${pick.number}${pick.set?.official ? '/' + pick.set.official : ''}`),
        h('div', { class: 'num', style: { fontWeight: 800, fontSize: '18px', marginTop: '4px' } }, p ? usd(p.usd) : 'No price'));
      const prompt = classicPrompt(cands, pick);
      classicTarget = prompt?.target ?? null;
      classicFlag.hidden = !prompt;
      if (prompt) {
        classicFlag.replaceChildren(
          h('span', {}, prompt.classicSelected
            ? 'Showing the gold-border 30th Classic Collection printing.'
            : 'Gold border? Also printed in the 30th Classic Collection.'),
          h('span', { class: 'classic-flag-action' }, prompt.classicSelected ? 'Switch back ›' : 'Use 30th ›'));
      }
    }
    update();

    // This photo is a new physical copy: an unsaved check from an earlier scan of the same card no longer applies.
    const pickForCard = () => {
      window.__lastCaptureFor = pick.id;
      clearCardChecks(pick.id);
    };
    const searchQ = [read.name || pick.name, read.number && read.total ? `${read.number}/${read.total}` : read.number].filter(Boolean).join(' ');
    showSheet(
      confidence === 'low'
        ? h('div', { class: 'muted small' }, 'Best guess from the picture. Check it, or pick another.')
        : confidence === 'high' && !confirmed
          ? h('div', { class: 'muted small' }, 'Number not read — check carefully. The same artwork can appear in more than one set.')
          : null,
      h('div', { class: 'match' },
        h('div', {}, pc, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Your card')),
        h('div', {}, matchImg, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Best match'))),
      label,
      classicFlag,
      strip ? h('div', {}, h('div', { class: 'muted small', style: { marginBottom: '6px' } }, 'Not it? Pick another:'), strip) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { pickForCard(); location.hash = `#/card/${encodeURIComponent(pick.id)}`; } },
          icon('check', { size: 18 }), 'This is it'),
        // Straight to centering on this photo: for your own card or one you're thinking of buying.
        h('button', { class: 'btn', onclick: () => { pickForCard(); location.hash = `#/center/${encodeURIComponent(pick.id)}`; } },
          'Check centering')),
      h('div', { class: 'row' },
        h('a', { class: 'btn ghost', href: `#/search?q=${encodeURIComponent(searchQ)}` }, 'Search instead'),
        h('button', { class: 'btn ghost', onclick: closeSheet }, 'Scan another')));
  }


  // ---------- continuous mode ----------
  let loop = null;
  const session = createSession();
  const detector = createSteadyDetector();
  let undoTimer = null;

  function setMode(m) {
    if (m === mode || busy) return;
    mode = m;
    modes.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(['one', 'continuous', 'slab'][i] === m)));
    const continuous = m === 'continuous';
    shutterRow.hidden = continuous;
    tray.hidden = !continuous;
    clearInterval(loop);
    loop = continuous ? setInterval(tick, TICK_MS) : null;
    frame.classList.toggle('slab', m === 'slab');
    if (!cameraMsg) setStatus(continuous ? HOLD : m === 'slab' ? SLAB_READY : READY);
    renderTray();
  }

  // Development only: window.__scanFeed = <img|canvas> stands in for the camera (the preview has none).
  let feedSrc = null;
  let feedCanvas = null;
  function feed() {
    const f = import.meta.env.DEV ? window.__scanFeed : null;
    if (!f) return null;
    if (f !== feedSrc) {
      feedSrc = f;
      feedCanvas = toCanvas(f, 1600);
    }
    return feedCanvas;
  }

  function tick() {
    if (mode !== 'continuous' || busy || sheet || !alive) return;
    const fed = feed();
    if (!fed && !(video.videoWidth > 0)) return;
    const raw = fed || captureFrame(video, frame);
    const thumb = frameThumb(raw);
    const state = detector.push(thumb);
    // 'waiting' keeps the last message ("Furret · added") up until the card is taken away.
    if (state === 'moving') {
      setStatus(HOLD);
      session.cardLeft();
    }
    if (state === 'steady') scanHeld(raw, fed ? raw : cropFraction(raw, MARGIN), thumb);
  }

  async function scanHeld(raw, inner, thumb) {
    busy = true;
    setStatus('Looking it up…');
    try {
      const straightened = await straighten(raw);
      const flat = straightened || inner;
      const r = await recognize(flat, inner, { verify: AUTO_ADD_ENABLED });
      if (!alive || mode !== 'continuous') return;
      // A weak guess is usually no card at all (the table, a hand): don't interrupt with a sheet.
      if (import.meta.env.DEV) window.__lastScan = { confidence: r.confidence, ids: r.cands.map((c) => c.id) };
      if (!r.cands.length || r.confidence === 'low') {
        setStatus("Couldn't read it · move it and try again");
        return done(thumb);
      }
      // Still the card just added (a nudge, not a new card): don't offer it again.
      if (session.isRepeat(r.cands[0].id)) {
        setStatus(`${r.cands[0].name} · already added`, true);
        return done(thumb);
      }
      choose(r.cands[0], r, flat, thumb);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('continuous scan failed', e);
      setStatus(e?.offline ? "Can't reach the card database · try again" : "Couldn't read it · move it and try again");
      done(thumb);
    }
  }

  /** Finished with the card in front of the camera: wait for it to leave before scanning again. */
  function done(thumb) {
    sheet?.remove();
    sheet = null;
    busy = false;
    // Remember the frame as it is now, not as it was when the scan began: the hand drifts while a sheet is up.
    const fed = feed();
    detector.accept(fed || video.videoWidth > 0 ? frameThumb(fed || captureFrame(video, frame)) : thumb);
    ensureCamera();
  }

  function choose(card, r, flat, thumb) {
    const priced = priceVariants(card).filter((v) => priceFor(card, v));
    // A card sold in more than one version (normal / reverse holo): the picture can't tell which, so ask.
    if (priced.length > 1) return askVersion(card, r, flat, thumb, priced);
    const variant = priced[0] || defaultVariant(card);
    // Without a tap only when the printed number agrees: identical-art reprints fool the picture alone.
    if (r.confirmed && AUTO_ADD_ENABLED) {
      done(thumb);
      return addFromScan(card, variant);
    }
    confirmAdd(card, variant, r, flat, thumb);
  }

  function otherMatches(card, r, flat, thumb) {
    const others = r.cands.filter((c) => c.id !== card.id);
    if (!others.length) return null;
    return h('div', {},
      h('div', { class: 'muted small', style: { marginBottom: '6px' } }, 'Not it? Pick another:'),
      h('div', { class: 'strip', role: 'group', 'aria-label': 'Other matches' },
        others.map((c) => h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': `${c.name}, ${c.set?.name}`, onclick: () => choose(c, r, flat, thumb) },
          h('img', { src: c.thumb, alt: '' })))));
  }

  function cardHeader(card, flat) {
    return h('div', { class: 'match' },
      h('div', {}, toCanvas(flat, 600)),
      h('div', {}, h('img', { src: card.image || card.thumb || '', alt: '' })));
  }

  function askVersion(card, r, flat, thumb, priced) {
    setStatus(`${card.name} · which version?`, true);
    showSheet(
      cardHeader(card, flat),
      h('div', {}, h('div', { style: { fontWeight: 800, fontSize: '20px' } }, card.name),
        h('div', { class: 'muted small' }, `${card.set?.name ?? ''} · #${card.number}`)),
      h('div', { class: 'stack', style: { gap: '8px' } },
        priced.map((v) => h('button', { type: 'button', class: 'btn block version', onclick: () => { done(thumb); addFromScan(card, v); } },
          h('span', {}, variantLabel(v)), h('span', { class: 'num' }, usd(priceFor(card, v).usd))))),
      otherMatches(card, r, flat, thumb),
      h('button', { class: 'btn ghost block', onclick: () => { setStatus(HOLD); done(thumb); } }, 'Not it'));
  }

  function confirmAdd(card, variant, r, flat, thumb) {
    const p = priceFor(card, variant);
    setStatus(`${card.name} · ${r.confidence === 'low' ? 'best guess' : 'found'}`, r.confidence !== 'low');
    showSheet(
      cardHeader(card, flat),
      h('div', {}, h('div', { style: { fontWeight: 800, fontSize: '20px' } }, card.name),
        h('div', { class: 'muted small' }, `${card.set?.name ?? ''} · #${card.number} · ${variantLabel(variant)}`),
        h('div', { class: 'num', style: { fontWeight: 800, fontSize: '18px', marginTop: '4px' } }, p ? usd(p.usd) : 'No price')),
      otherMatches(card, r, flat, thumb),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { done(thumb); addFromScan(card, variant); } }, icon('plus', { size: 18 }), 'Add'),
        h('button', { class: 'btn', onclick: () => { setStatus(HOLD); done(thumb); } }, 'Not it')));
  }

  async function addFromScan(card, variant) {
    await addItem(card, variant);
    const key = itemKey({ cardId: card.id, variant });
    session.add({ key, cardId: card.id, name: card.name, variant, usd: priceFor(card, variant)?.usd ?? null, thumb: card.thumb ?? null, at: Date.now() });
    renderTray();
    setStatus(`${card.name} · added`, true);
    clearTimeout(undoTimer);
    undoChip.hidden = false;
    undoChip.onclick = () => {
      undoChip.hidden = true;
      undoAdd(key);
    };
    undoTimer = setTimeout(() => { undoChip.hidden = true; }, UNDO_MS);
  }

  async function undoAdd(key) {
    const it = await getItem(key);
    if (it && it.qty > 1) await adjustQty(key, -1);
    else if (it) await removeItem(key);
    const gone = session.undo(key);
    renderTray();
    if (gone) toast(`Removed ${gone.name}`);
  }

  function renderTray() {
    const list = session.entries();
    trayText.replaceChildren(
      h('div', { style: { fontWeight: 800 } }, list.length ? `${list.length} card${list.length === 1 ? '' : 's'}` : 'Nothing yet'),
      h('div', { class: 'muted small num' }, list.length ? usd(session.total()) : 'Added cards show here'));
    trayThumbs.replaceChildren(...list.slice(-3).reverse().map((e) => (e.thumb ? h('img', { src: e.thumb, alt: '' }) : h('div', { class: 'ph' }))));
    tray.querySelector('button').disabled = !list.length;
  }

  function openReview() {
    const list = session.entries().reverse();
    showSheet(
      h('div', { class: 'row', style: { justifyContent: 'space-between' } },
        h('h2', { style: { margin: 0 } }, 'This session'),
        h('div', { class: 'num', style: { fontWeight: 800 } }, usd(session.total()))),
      h('div', { class: 'stack', style: { gap: '10px' } },
        list.map((e) => h('div', { class: 'review-row' },
          e.thumb ? h('img', { src: e.thumb, alt: '' }) : h('div', { class: 'ph' }),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', { style: { fontWeight: 700 } }, e.name),
            h('div', { class: 'muted small' }, `${variantLabel(e.variant)} · ${e.usd != null ? usd(e.usd) : 'No price'}`)),
          h('button', { type: 'button', class: 'btn ghost', 'aria-label': `Undo ${e.name}`, onclick: async () => { await undoAdd(e.key); openReview(); } }, 'Undo'),
          // Change: take this add back and look the card up by hand.
          h('button', { type: 'button', class: 'btn ghost', 'aria-label': `Change ${e.name}`, onclick: async () => { await undoAdd(e.key); location.hash = `#/search?q=${encodeURIComponent(e.name)}`; } }, 'Change')))),
      h('button', { class: 'btn primary block', onclick: () => { sheet?.remove(); sheet = null; ensureCamera(); } }, 'Keep scanning'),
      h('a', { class: 'btn ghost block', href: '#/vault' }, 'Open Vault'));
  }

  // ---------- slab mode ----------
  async function scanSlab(slab, offProgress, started) {
    try {
      const [x0, y0, x1, y1] = CARD_WINDOW;
      const win = h('canvas');
      win.width = Math.round(slab.width * (x1 - x0));
      win.height = Math.round(slab.height * (y1 - y0));
      win.getContext('2d').drawImage(slab, slab.width * x0, slab.height * y0, win.width, win.height, 0, 0, win.width, win.height);
      const [straightened, labelText] = await Promise.all([straighten(win), readLabel(slab)]);
      const label = parseSlabLabel(labelText);
      // The card's own number is behind plastic and often unreadable; the label prints it clearly.
      // Cards with that number confirm the picture, or outrank it when the picture is unsure.
      const hints = label.number ? await findByNumber(label.number, null, label.name).catch(() => []) : [];
      const rec = await recognize(straightened || win, win, { hints });
      offProgress();
      const cands = rec.cands;
      window.__lastScan = { ms: Math.round(performance.now() - started), confidence: rec.confidence, ids: cands.map((c) => c.id), label };
      if (!alive) return;
      if (!cands.length) return showMiss({ name: label.name });
      showSlab(straightened || win, cands, label, rec.confidence);
    } catch (e) {
      offProgress();
      if (!alive) return;
      setStatus("Couldn't read it");
      showSheet(
        h('p', { class: 'error' }, e?.offline ? "Couldn't reach the card database." : 'Something went wrong reading the slab.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: closeSheet }, 'Try again'), h('a', { class: 'btn', href: '#/search' }, 'Search')));
    }
  }

  function showSlab(photo, cands, label, confidence) {
    let pick = cands[0];
    const cert = h('input', { class: 'input', inputmode: 'numeric', placeholder: 'Cert number (optional)', value: label.cert || '', 'aria-label': 'Cert number' });
    const variantSel = h('select', { class: 'chip-select', 'aria-label': 'Version' });
    variantSel.addEventListener('change', update);
    const matchImg = h('img', { alt: '' });
    const title = h('div');
    const { company, grade, addBtn } = createSlabEntry(label, { onChange: update, onAdd: add });
    const strip = cands.length > 1
      ? h('div', { class: 'strip', role: 'group', 'aria-label': 'Other matches' },
          cands.map((c) => h('button', { type: 'button', 'aria-pressed': String(c === pick), 'aria-label': `${c.name}, ${c.set?.name}`, onclick: (e) => {
            pick = c;
            strip.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
            e.currentTarget.setAttribute('aria-pressed', 'true');
            fillVariants();
            update();
          } }, h('img', { src: c.thumb, alt: '' }))))
      : null;

    function fillVariants() {
      const vs = priceVariants(pick);
      const list = vs.length ? vs : [defaultVariant(pick)];
      variantSel.replaceChildren(...list.map((v) => h('option', { value: v, selected: v === defaultVariant(pick) }, variantLabel(v))));
      variantSel.hidden = list.length < 2;
    }
    function update() {
      matchImg.src = pick.image || pick.thumb || '';
      title.replaceChildren(
        h('div', { style: { fontWeight: 800, fontSize: '20px' } }, pick.name),
        h('div', { class: 'muted small' }, `${pick.set?.name ?? ''} · #${pick.number}${pick.set?.official ? '/' + pick.set.official : ''}`));
    }
    async function add(selection) {
      const g = { company: selection.company, grade: selection.grade };
      if (cert.value.trim()) g.cert = cert.value.trim();
      await addItem(pick, variantSel.value, g);
      toast(`Added ${g.company} ${g.grade} ${pick.name}`);
      closeSheet();
    }
    fillVariants();
    update();
    setStatus(`${pick.name} · ${label.grade != null ? `${label.company || 'PSA'} ${label.grade}` : 'set the grade'}`, true);
    showSheet(
      confidence === 'low' ? h('div', { class: 'muted small' }, 'Best guess from the picture. Check it, or pick another.') : null,
      h('div', { class: 'match' },
        h('div', {}, toCanvas(photo, 600), h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Your slab')),
        h('div', {}, matchImg, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Best match'))),
      title,
      h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, company, grade, variantSel),
      label.grade == null ? h('div', { class: 'muted small' }, "Couldn't read the grade on the label. Set it above.") : null,
      cert,
      strip ? h('div', {}, h('div', { class: 'muted small', style: { marginBottom: '6px' } }, 'Not it? Pick another:'), strip) : null,
      h('div', { class: 'row' }, addBtn, h('a', { class: 'btn', href: `#/search?q=${encodeURIComponent(label.name || pick.name)}` }, 'Search instead')),
      h('button', { class: 'btn ghost block', onclick: closeSheet }, 'Scan another'));
  }

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    const img = await loadImage(f);
    capture(toCanvas(img, 1600));
  });

  startCamera();
  warmUp();
  // Fetch the picture index now so the first scan doesn't wait for it (cached after one download).
  loadIndex();
  // Start fetching the straightening engine in the background; scanning works without it.
  setTimeout(() => loadOpenCV().catch(() => {}), 1500);

  return () => {
    alive = false;
    clearInterval(loop);
    clearTimeout(undoTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', onVisibility);
    stopCamera();
  };
}

function cropFraction(src, m) {
  const c = document.createElement('canvas');
  const sx = Math.round(src.width * m);
  const sy = Math.round(src.height * m);
  c.width = src.width - 2 * sx;
  c.height = src.height - 2 * sy;
  c.getContext('2d').drawImage(src, sx, sy, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}
