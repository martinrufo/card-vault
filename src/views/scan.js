import { h } from '../ui/dom.js';
import { captureFrame, toCanvas, straighten, recognizeCard, warmUp, loadOpenCV, sharpness, onOcrProgress, isOcrReady } from '../lib/ocr.js';
import { findByNumber } from '../lib/tcgdex.js';
import { rankCandidates, nameMatches } from '../lib/parse.js';
import { lookScores, reorderByLook } from '../lib/imagematch.js';
import { priceFor, defaultVariant } from '../lib/pricing.js';
import { usd } from '../ui/dom.js';

const MARGIN = 0.06 / 1.12; // captureFrame adds 6% around the frame on each side

export function render(el) {
  const video = h('video', { playsinline: true, muted: true, autoplay: true });
  const frame = h('div', { class: 'frame', 'aria-hidden': 'true' });
  const hint = h('div', { class: 'hint' }, 'Fit the card inside the frame');
  const shutter = h('button', { class: 'shutter', 'aria-label': 'Scan card', onclick: () => capture() });
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const controls = h('div', { class: 'controls' },
    shutter,
    h('div', { class: 'row', style: { gap: '20px' } },
      h('button', { class: 'alt', onclick: () => fileInput.click() }, 'Use a photo'),
      h('a', { class: 'alt', href: '#/search', style: { textDecoration: 'none' } }, 'Type it instead')));
  const wrap = h('div', { class: 'scan' }, video, frame, hint, controls, fileInput);
  el.append(wrap);

  let stream = null;
  let alive = true;
  let busy = false;
  let sheet = null;
  let frozen = null;

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return noCamera('This browser has no camera access here.');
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
    } catch (e) {
      noCamera(e?.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in your browser settings, or use a photo.' : "Couldn't start the camera.");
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

  function noCamera(msg) {
    hint.textContent = msg;
    shutter.disabled = true;
    shutter.style.opacity = '0.3';
  }

  function closeSheet() {
    sheet?.remove();
    sheet = null;
    frozen?.remove();
    frozen = null;
    busy = false;
    hint.textContent = 'Fit the card inside the frame';
    controls.hidden = false;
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

    let raw;
    let inner;
    if (fromCanvas) {
      raw = fromCanvas;
      inner = fromCanvas;
    } else {
      // Take three frames a moment apart and keep the sharpest: one is usually free of hand shake.
      hint.textContent = 'Hold steady…';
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
      hint.textContent = '';
      inner = cropFraction(raw, MARGIN);
      frozen = h('canvas', { class: 'freeze' });
      const ctx = frozen.getContext('2d');
      frozen.width = video.videoWidth;
      frozen.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      wrap.insertBefore(frozen, frame);
    }

    const status = h('span', {}, 'Reading card…');
    const bar = h('div', { class: 'progress', hidden: isOcrReady() }, h('div'));
    showSheet(h('div', { class: 'row', style: { justifyContent: 'center', gap: '12px' } }, h('div', { class: 'spinner' }), status), bar);
    const offProgress = onOcrProgress((p) => {
      if (p >= 1) {
        bar.hidden = true;
        status.textContent = 'Reading card…';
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
      let read = await recognizeCard(flat);
      // Straightening can pick the wrong outline; if no number came out, try the plain crop too.
      if (!read.number && straightened) {
        const plain = await recognizeCard(inner);
        if (plain.number) read = { ...plain, name: plain.name || read.name };
      }
      offProgress();
      let cands = [];
      if (read.number) {
        cands = rankCandidates(await findByNumber(read.number, read.total, null, read.setId), read);
        // A misread total can land on the wrong set: if the name doesn't fit, also look the number up by name.
        if (read.name && !nameMatches(read.name, cands[0]?.name)) {
          const byName = await findByNumber(read.number, null, read.name).catch(() => []);
          const seen = new Set(cands.map((c) => c.id));
          cands = rankCandidates([...cands, ...byName.filter((c) => !seen.has(c.id))], read);
        }
      }
      if (!alive) return;
      if (!cands.length && read.name) {
        const q = [read.name, read.number].filter(Boolean).join(' ');
        location.hash = `#/search?q=${encodeURIComponent(q)}`;
        return;
      }
      if (!cands.length) return showMiss(read);
      if (cands.length > 1) cands = reorderByLook(cands, await lookScores(flat, cands));
      showMatch(flat, cands, read);
    } catch (e) {
      offProgress();
      if (!alive) return;
      showSheet(
        h('p', { class: 'error' }, e?.ocrLoad
          ? "Couldn't download the card reader. Check your connection and try again; after one download it works offline."
          : e?.offline ? "Couldn't reach the card database." : 'Something went wrong reading the card.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: closeSheet }, 'Try again'), h('a', { class: 'btn', href: '#/search' }, 'Search')));
    }
  }

  function showMiss(read) {
    showSheet(
      h('h2', {}, "Couldn't read this card"),
      h('p', { class: 'muted small' }, 'Hold it flat, fill the frame, and avoid glare on the number in the bottom corner. Sleeves can cause glare.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: closeSheet }, 'Try again'),
        h('a', { class: 'btn', href: `#/search${read.name ? '?q=' + encodeURIComponent(read.name) : ''}` }, 'Search')));
  }

  function showMatch(photo, cands, read) {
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
        h('div', { style: { fontWeight: 700, fontSize: '18px' } }, pick.name),
        h('div', { class: 'muted small' }, `${pick.set?.name ?? ''} · #${pick.number}${pick.set?.official ? '/' + pick.set.official : ''}`),
        h('div', { class: 'num', style: { fontWeight: 700, marginTop: '4px' } }, p ? usd(p.usd) : 'No price'));
    }
    update();

    showSheet(
      h('div', { class: 'match' },
        h('div', {}, pc, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Your card')),
        h('div', {}, matchImg, h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '4px' } }, 'Best match'))),
      label,
      strip ? h('div', {}, h('div', { class: 'muted small', style: { marginBottom: '6px' } }, 'Not it? Pick another:'), strip) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { window.__lastCaptureFor = pick.id; location.hash = `#/card/${encodeURIComponent(pick.id)}`; } }, 'This is it'),
        h('a', { class: 'btn', href: `#/search?q=${encodeURIComponent([read.name, read.number && read.total ? `${read.number}/${read.total}` : read.number].filter(Boolean).join(' '))}` }, 'Search instead')),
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

