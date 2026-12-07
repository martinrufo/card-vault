import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import {
  captureFrame, toCanvas, straighten, recognizeCard, warmUp, loadOpenCV, sharpness, onOcrProgress, isOcrReady,
  cardPixels, cardCrop,
} from '../lib/ocr.js';
import { findByNumber, getCard } from '../lib/tcgdex.js';
import { rankCandidates, nameMatches } from '../lib/parse.js';
import { lookScores, reorderByLook } from '../lib/imagematch.js';
import { fingerprint } from '../lib/fingerprint.js';
import { loadIndex, topMatches, decide } from '../lib/matcher.js';
import { priceFor, defaultVariant } from '../lib/pricing.js';
import { usd } from '../ui/dom.js';

const MARGIN = 0.06 / 1.12; // captureFrame adds 6% around the frame on each side
// When the card outline wasn't found, the card is somewhere in the middle at an unknown size:
// try a few centred card-shaped crops and keep whichever the index recognises best.
const CROPS = [1, 0.92, 0.85, 0.78];
const MAX_CANDS = 5;
const READY = 'Fit the card in the frame';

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
  let cands = rankCandidates(await findByNumber(read.number, read.total, null, read.setId), read);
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
 * @returns {Promise<{cands: object[], confidence: 'high'|'medium'|'low', read: object}>}
 */
export async function recognize(flat, inner) {
  const index = await loadIndex();
  let matches = [];
  if (index) {
    const views = flat !== inner ? [flat] : CROPS.map((f) => (f === 1 ? inner : cardCrop(inner, f)));
    for (const v of views) {
      const px = cardPixels(v);
      const m = topMatches(index, fingerprint(px.data, px.width, px.height), MAX_CANDS);
      if (m.length && (!matches.length || m[0].score > matches[0].score)) matches = m;
    }
  }

  let decision = decide({ matches, ocrIds: [] });
  let read = {};
  let byNumber = [];
  if (decision.confidence !== 'high') {
    read = await readText(flat, inner);
    byNumber = await cardsByNumber(read);
    decision = decide({ matches, ocrIds: byNumber.map((c) => c.id), read });
  }

  const known = new Map(byNumber.map((c) => [c.id, c]));
  const ids = decision.ids.slice(0, MAX_CANDS);
  let cands = (await Promise.all(ids.map((id) => known.get(id) || getCard(id).catch(() => null)))).filter(Boolean);
  // Without a picture index (offline, first load failed) fall back to v1's look-alike tie-break.
  if (!index && cands.length > 1) cands = reorderByLook(cands, await lookScores(flat, cands));
  return { cands, confidence: decision.confidence, read };
}

export function render(el) {
  const video = h('video', { playsinline: true, muted: true, autoplay: true });
  const frame = h('div', { class: 'frame', 'aria-hidden': 'true' },
    ...['tl', 'tr', 'bl', 'br'].map((k) => h('span', { class: `corner ${k}` })));
  const pill = h('div', { class: 'pill status', role: 'status' }, READY);
  const shutter = h('button', { class: 'shutter', 'aria-label': 'Scan card', onclick: () => capture() });
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Scan mode' },
    h('button', { type: 'button', 'aria-pressed': 'true' }, 'One card'),
    h('button', { type: 'button', 'aria-pressed': 'false', disabled: true }, 'Continuous'),
    h('button', { type: 'button', 'aria-pressed': 'false', disabled: true }, 'Slab'));
  const controls = h('div', { class: 'controls' },
    modes,
    h('div', { class: 'shutter-row' },
      h('button', { class: 'alt', onclick: () => fileInput.click() }, 'Use a photo'),
      shutter,
      h('a', { class: 'alt', href: '#/search' }, 'Type it')));
  const wrap = h('div', { class: 'scan' }, video, frame, pill, controls, fileInput);
  el.append(wrap);

  const setStatus = (text, ok = false) => {
    pill.textContent = text;
    pill.classList.toggle('ok', ok);
    frame.classList.toggle('found', ok);
  };

  let stream = null;
  let alive = true;
  let busy = false;
  let sheet = null;
  let frozen = null;
  let cameraMsg = null; // why the camera isn't available, if it isn't

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return noCamera('No camera here · use a photo');
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
        audio: false,
      });
      // The user may have left Scan while the permission prompt was up: don't leave the camera on.
      if (!alive) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      // iOS ends the track when the phone locks or another app takes the camera.
      s.getVideoTracks().forEach((t) => t.addEventListener('ended', () => { if (stream === s) restartCamera(); }));
      video.srcObject = stream;
      await video.play().catch(() => {});
      cameraMsg = null;
      shutter.disabled = false;
      if (!sheet) setStatus(READY);
    } catch (e) {
      noCamera(e?.name === 'NotAllowedError' ? 'Camera blocked · allow it in Settings or use a photo' : "Couldn't start the camera · use a photo");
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
    setStatus(msg);
    shutter.disabled = true;
  }

  function closeSheet() {
    sheet?.remove();
    sheet = null;
    frozen?.remove();
    frozen = null;
    busy = false;
    controls.hidden = false;
    setStatus(cameraMsg || READY);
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

    try {
      const straightened = await straighten(raw);
      const flat = straightened || inner;
      window.__lastCapture = toCanvas(flat, 1200);
      // Centering may only auto-place the card edges if the photo really was straightened.
      window.__lastCaptureStraightened = !!straightened;
      const { cands, confidence, read } = await recognize(flat, inner);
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
      showMatch(flat, cands, read, confidence);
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

  function showMatch(photo, cands, read, confidence) {
    let pick = cands[0];
    const matchImg = h('img', { alt: '' });
    const label = h('div');
    const pc = toCanvas(photo, 600);
    const strip = cands.length > 1
      ? h('div', { class: 'strip', role: 'group', 'aria-label': 'Other matches' },
          cands.map((c) => h('button', { type: 'button', 'aria-pressed': String(c === pick), 'aria-label': `${c.name}, ${c.set?.name}`, onclick: (e) => {
            pick = c;
            strip.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
            e.currentTarget.setAttribute('aria-pressed', 'true');
            update();
          } }, h('img', { src: c.thumb, alt: '' }))))
      : null;

    function update() {
      matchImg.src = pick.image || pick.thumb || '';
      const p = priceFor(pick, defaultVariant(pick));
      label.replaceChildren(
        h('div', { style: { fontWeight: 800, fontSize: '20px', letterSpacing: '-0.01em' } }, pick.name),
        h('div', { class: 'muted small' }, `${pick.set?.name ?? ''} · #${pick.number}${pick.set?.official ? '/' + pick.set.official : ''}`),
        h('div', { class: 'num', style: { fontWeight: 800, fontSize: '18px', marginTop: '4px' } }, p ? usd(p.usd) : 'No price'));
    }
    update();

    const searchQ = [read.name || pick.name, read.number && read.total ? `${read.number}/${read.total}` : read.number].filter(Boolean).join(' ');
    showSheet(
      confidence === 'low' ? h('div', { class: 'muted small' }, 'Best guess from the picture. Check it, or pick another.') : null,
      h('div', { class: 'match' },
        h('div', {}, pc, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Your card')),
        h('div', {}, matchImg, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Best match'))),
      label,
      strip ? h('div', {}, h('div', { class: 'muted small', style: { marginBottom: '6px' } }, 'Not it? Pick another:'), strip) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { window.__lastCaptureFor = pick.id; location.hash = `#/card/${encodeURIComponent(pick.id)}`; } },
          icon('check', { size: 18 }), 'This is it'),
        h('a', { class: 'btn', href: `#/search?q=${encodeURIComponent(searchQ)}` }, 'Search instead')),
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
    img.onerror = reject;
    img.src = url;
  });
}
