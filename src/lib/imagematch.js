// Tie-breaker for scan matches: compare a tiny thumbnail of the photo with each candidate's card image.

const W = 18;
const H = 25;
const MARGIN = 0.15;

/** Pearson correlation of two equal-length signatures (-1..1); 0 if either is flat. */
export function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

/**
 * Put the best-looking candidate first, but only when it clearly beats the current first pick.
 * @param {Array<{id: string}>} cands ranked by text
 * @param {Map<string, number>} looks id -> correlation
 */
export function reorderByLook(cands, looks) {
  const first = looks.get(cands[0]?.id) ?? -1;
  const best = Math.max(...cands.map((c) => looks.get(c.id) ?? -1));
  if (best - first < MARGIN) return cands;
  const scored = cands.filter((c) => looks.has(c.id)).sort((a, b) => looks.get(b.id) - looks.get(a.id));
  return [...scored, ...cands.filter((c) => !looks.has(c.id))];
}

/** RGB signature of an image or canvas, card-shaped. */
export function signature(source) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const out = new Float32Array(W * H * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) {
    out[j++] = d[i];
    out[j++] = d[i + 1];
    out[j++] = d[i + 2];
  }
  return out;
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/**
 * Score candidates by how much they look like the photo. Failures are skipped.
 * @param {HTMLCanvasElement} photo the straightened (or framed) card
 * @param {Array<{id: string, thumb: string|null}>} cands
 * @param {number} [timeoutMs]
 * @returns {Promise<Map<string, number>>}
 */
export async function lookScores(photo, cands, timeoutMs = 2500) {
  const mine = signature(photo);
  const looks = new Map();
  const timeout = new Promise((r) => setTimeout(r, timeoutMs));
  await Promise.race([
    timeout,
    Promise.all(
      cands.slice(0, 10).map(async (c) => {
        if (!c.thumb) return;
        try {
          looks.set(c.id, correlation(mine, signature(await loadImg(c.thumb))));
        } catch {
          /* skip */
        }
      })
    ),
  ]);
  return looks;
}
