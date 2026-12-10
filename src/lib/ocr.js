// In-browser card reading: crop the frame, optionally straighten the card (jscanify + OpenCV.js, MIT),
// then OCR the name strip and number strip with Tesseract.js.
import { createWorker, PSM } from 'tesseract.js';
import { parseCollectorNumber, parseName, parseSetCode } from './parse.js';
import { quadFromContour, isCardQuad, quadArea } from './corners.js';

const CARD_RATIO = 63 / 88;

/** Crop the live video to the on-screen card frame, accounting for object-fit: cover. */
export function captureFrame(video, frameEl) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const vr = video.getBoundingClientRect();
  const scale = Math.max(vr.width / vw, vr.height / vh);
  const offX = (vr.width - vw * scale) / 2;
  const offY = (vr.height - vh * scale) / 2;
  const fr = frameEl.getBoundingClientRect();
  // Small margin so the card edge is inside the crop for straightening.
  const m = 0.06;
  const sx = (fr.left - vr.left - offX - fr.width * m) / scale;
  const sy = (fr.top - vr.top - offY - fr.height * m) / scale;
  const sw = (fr.width * (1 + 2 * m)) / scale;
  const sh = (fr.height * (1 + 2 * m)) / scale;
  const c = document.createElement('canvas');
  c.width = Math.round(sw);
  c.height = Math.round(sh);
  c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

/** Focus score (variance of a Laplacian on a small grayscale copy). Higher is sharper. */
export function sharpness(canvas) {
  const w = 240;
  const hgt = Math.max(1, Math.round((canvas.height / canvas.width) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, hgt);
  const d = ctx.getImageData(0, 0, w, hgt).data;
  const g = new Float32Array(w * hgt);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < hgt - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += l;
      sq += l * l;
      n++;
    }
  }
  return n ? sq / n - (sum / n) ** 2 : 0;
}

/** Draw an image/file into a canvas no larger than maxSide. */
export function toCanvas(source, maxSide = 1600) {
  const w = source.naturalWidth || source.videoWidth || source.width;
  const h = source.naturalHeight || source.videoHeight || source.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/** The card's pixels at the index's own size (245×342), ready for fingerprint(). */
export function cardPixels(canvas) {
  const width = 245;
  const height = 342;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** A centred, card-shaped crop covering `fraction` of the image's limiting side. */
export function cardCrop(src, fraction) {
  const w = src.width;
  const h = src.height;
  const [cw, ch] = w / h > CARD_RATIO ? [h * fraction * CARD_RATIO, h * fraction] : [w * fraction, (w * fraction) / CARD_RATIO];
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw));
  c.height = Math.max(1, Math.round(ch));
  c.getContext('2d').drawImage(src, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, c.width, c.height);
  return c;
}

// ---------- straightening (optional, lazy) ----------
// The OpenCV.js module object is "thenable": resolving a promise with it, or awaiting it, loops forever.
// So this promise resolves with `true` and callers read window.cv.
let cvPromise = null;
const CV_START_TIMEOUT_MS = 15000;
export function loadOpenCV() {
  if (cvPromise) return cvPromise;
  cvPromise = new Promise((resolve, reject) => {
    if (window.cv?.Mat) return resolve(true);
    const s = document.createElement('script');
    s.src = new URL('vendor/opencv.js', document.baseURI).href;
    s.async = true;
    s.onerror = () => {
      cvPromise = null;
      reject(new Error('OpenCV failed to load'));
    };
    s.onload = () => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (window.cv?.Mat) {
          clearInterval(poll);
          resolve(true);
        } else if (Date.now() - started >= CV_START_TIMEOUT_MS) {
          // The script loaded but never initialized; stop polling and allow a later retry.
          clearInterval(poll);
          cvPromise = null;
          reject(new Error('OpenCV failed to start'));
        }
      }, 100);
    };
    document.head.append(s);
  });
  return cvPromise;
}

let scanner = null;
async function getScanner() {
  if (scanner) return scanner;
  await loadOpenCV();
  const { default: Jscanify } = await import('jscanify/client');
  scanner = new Jscanify();
  return scanner;
}

/**
 * Find the card in the image and flatten it to a 630x880 canvas. Returns null if no convincing card outline.
 * @param {HTMLCanvasElement} canvas
 * @param {number} [timeoutMs] give up (and keep loading in the background) if OpenCV isn't ready in time
 */
export async function straighten(canvas, timeoutMs = 2500) {
  let s;
  try {
    s = await Promise.race([getScanner(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs))]);
  } catch {
    return null;
  }
  const cv = window.cv;
  const mats = [];
  try {
    const mat = cv.imread(canvas);
    mats.push(mat);
    // Same edge pipeline as jscanify's findPaperContour, but keep every candidate contour:
    // the largest is often the table/background reaching the frame edges (a wood table under
    // a head-on card), and warping that quad squishes the whole photo into a card rectangle.
    // A contour only counts if its outline actually looks like a card (see corners.js);
    // no convincing outline means no warp at all, never a distorted one.
    const edges = new cv.Mat();
    const blur = new cv.Mat();
    const thresh = new cv.Mat();
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    mats.push(edges, blur, thresh, contours, hierarchy);
    cv.Canny(mat, edges, 50, 200);
    cv.GaussianBlur(edges, blur, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
    cv.threshold(blur, thresh, 0, 255, cv.THRESH_OTSU);
    cv.findContours(thresh, contours, hierarchy, cv.RETR_CCOMP, cv.CHAIN_APPROX_SIMPLE);

    const imgArea = canvas.width * canvas.height;
    const candidates = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      mats.push(contour);
      const area = cv.contourArea(contour);
      if (area >= imgArea * 0.08) candidates.push({ contour, area });
    }
    candidates.sort((a, b) => b.area - a.area);

    let best = null;
    for (const { contour, area } of candidates.slice(0, 12)) {
      const pts = contour.data32S;
      const points = new Array(pts.length / 2);
      for (let i = 0; i < points.length; i++) points[i] = { x: pts[i * 2], y: pts[i * 2 + 1] };
      const corners = quadFromContour(points);
      if (!corners || !isCardQuad(corners, area, CARD_RATIO, canvas.width, canvas.height)) continue;
      const quad = quadArea(corners);
      if (!best || quad > best.quad) best = { corners, quad };
    }
    if (!best) return null;
    const { corners } = best;
    // Keep the card's own resolution (capped) so small print like the number stays readable.
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const w = Math.max(d(corners.topLeftCorner, corners.topRightCorner), d(corners.bottomLeftCorner, corners.bottomRightCorner));
    const outW = Math.round(Math.min(1400, Math.max(630, w)));
    const out = s.extractPaper(canvas, outW, Math.round(outW / CARD_RATIO), corners);
    return out || null;
  } catch {
    return null;
  } finally {
    for (const m of mats) m?.delete?.();
  }
}

// ---------- OCR ----------
// The engine is served with the app (scripts/vendor-ocr.mjs), not from a CDN, and Tesseract keeps the
// language data in IndexedDB after the first download.
const vendor = (f) => new URL(`vendor/tesseract/${f}`, document.baseURI).href;
const progressListeners = new Set();
let ocrReady = false;

/** Subscribe to engine download progress (0..1). Returns an unsubscribe function. */
export function onOcrProgress(fn) {
  progressListeners.add(fn);
  return () => progressListeners.delete(fn);
}
export const isOcrReady = () => ocrReady;

let workerPromise = null;
function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      workerPath: vendor('worker.min.js'),
      corePath: vendor(''),
      langPath: vendor(''),
      workerBlobURL: false,
      logger: (m) => {
        if (ocrReady || !/loading/.test(m.status || '')) return;
        // Two downloads: the core (~4 MB) then the language data (~3 MB).
        const p = m.status.includes('language') ? 0.5 + m.progress / 2 : m.progress / 2;
        progressListeners.forEach((fn) => fn(Math.min(1, p)));
      },
    })
      .then((w) => {
        ocrReady = true;
        progressListeners.forEach((fn) => fn(1));
        return w;
      })
      .catch((e) => {
        workerPromise = null;
        throw Object.assign(new Error('OCR engine failed to load'), { ocrLoad: true, cause: e });
      });
  }
  return workerPromise;
}
/** Start downloading the OCR engine early (call when the scan screen opens). */
export function warmUp() {
  getWorker().catch(() => {});
}

/** Crop a fractional region, scale up, grayscale and stretch contrast. */
function region(src, x0, y0, x1, y1, upscale = 2) {
  const sx = Math.round(src.width * x0);
  const sy = Math.round(src.height * y0);
  const sw = Math.round(src.width * (x1 - x0));
  const sh = Math.round(src.height * (y1 - y0));
  const c = document.createElement('canvas');
  c.width = sw * upscale;
  c.height = sh * upscale;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - min) / range) * 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const NUM_WHITELIST = '0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// One Tesseract worker is shared, and each read changes its settings (page mode, allowed characters):
// run reads one at a time so a slab's label read and its card read can't swap settings mid-job.
let ocrQueue = Promise.resolve();
function exclusive(fn) {
  const run = ocrQueue.then(fn, fn);
  ocrQueue = run.catch(() => {});
  return run;
}

/** Full-text read of a slab's label (the top 22% of the slab). */
export function readLabel(canvas) {
  return exclusive(async () => {
    const worker = await getWorker();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, tessedit_char_whitelist: '' });
    const up = Math.max(1, Math.min(4, Math.round(1600 / canvas.width)));
    const { data } = await worker.recognize(region(canvas, 0, 0, 1, 0.22, up));
    return data.text || '';
  });
}

/**
 * Read the collector number and name from a card image (ideally straightened, card filling the canvas).
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<{number: string|null, total: string|null, name: string|null, setCode: string|null, rawText: string}>}
 */
export function recognizeCard(canvas) {
  return exclusive(() => recognizeCardNow(canvas));
}

async function recognizeCardNow(canvas) {
  const worker = await getWorker();
  const read = async (c, psm, whitelist = '') => {
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: whitelist });
    const { data } = await worker.recognize(c);
    return data.text || '';
  };

  // Crop zones (fraction of card) after t-sinclair2500/pokemon-scanner: number at the bottom, name at the top.
  // Upscale so the tiny number print is ~30px tall for Tesseract.
  const up = Math.max(2, Math.min(5, Math.round(2400 / canvas.width)));
  // Modern cards print the number bottom-left; older ones bottom-right.
  const zones = [
    [0.02, 0.9, 0.5, 0.985],
    [0.5, 0.9, 0.98, 0.985],
    [0.0, 0.84, 1.0, 1.0],
  ];
  let numText = '';
  let num = null;
  for (const [x0, y0, x1, y1] of zones) {
    const t = await read(region(canvas, x0, y0, x1, y1, up), PSM.SPARSE_TEXT, NUM_WHITELIST);
    numText += t + '\n';
    num = parseCollectorNumber(t);
    if (num) break;
  }
  const setCode = parseSetCode(numText);
  const nameText = await read(region(canvas, 0.04, 0.02, 0.75, 0.1, Math.max(2, up - 1)), PSM.SINGLE_BLOCK);
  return {
    number: num?.number ?? null,
    total: num?.total ?? null,
    setId: num?.setId ?? null,
    name: parseName(nameText),
    setCode,
    rawText: `${nameText}\n---\n${numText}`,
  };
}
