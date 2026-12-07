#!/usr/bin/env node
// Renders synthetic "phone photos" of real cards for the scan accuracy harness (#/dev/accuracy).
//   node scripts/make-test-photos.mjs [--count 60]
// Writes public/__test/synth/*.jpg and public/__test/labels.json (file → expected card id).
// Needs the local index (npm run index) to pick cards that the matcher can know about.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = fileURLToPath(new URL('../public/__test/', import.meta.url));
const OUT = join(ROOT, 'synth');
const API = 'https://api.tcgdex.net/v2/en';
const count = Number(process.argv[process.argv.indexOf('--count') + 1]) || 60;

function prng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const rand = prng(20261207);
const between = (a, b) => a + (b - a) * rand();

// Spread the picks over the eras, old sets to Scarlet & Violet, so full-arts, holos and old borders all appear.
const ERAS = [/^(base|gym|neo|lc|si)/, /^(ex|pop)/, /^(dp|pl|hgss|col)/, /^(bw|xy|g1|dc)/, /^sm/, /^swsh/, /^sv/];

async function getJson(url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((res) => setTimeout(res, 1500 * i));
    }
  }
}

async function pickCards() {
  const index = JSON.parse(await readFile(new URL('../public/data/card-index.json', import.meta.url), 'utf8'));
  const known = new Set(index.ids);
  const all = (await getJson(`${API}/cards`)).filter((c) => c.image && known.has(c.id));
  const picks = [];
  const perEra = Math.ceil(count / ERAS.length);
  for (const era of ERAS) {
    const pool = all.filter((c) => era.test(c.id));
    for (let i = 0; i < perEra && pool.length && picks.length < count; i++) picks.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  }
  return picks;
}

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);

async function render(card, i) {
  let src = null;
  for (let attempt = 1; attempt <= 4 && !src; attempt++) {
    const res = await fetch(`${card.image}/high.webp`).catch(() => null);
    if (res?.ok) src = Buffer.from(await res.arrayBuffer());
    else if (res?.status === 404) break;
    else await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
  if (!src) {
    console.warn(`skip ${card.id}: image unavailable`);
    return null;
  }
  const W = 600, H = 825;
  const gain = between(0.6, 1.2);
  const warm = rand() < 0.5 ? 1 : -1;
  const t = between(4, 14) * warm;
  const layers = [];
  if (i % 3 === 0) {
    // Glare: a soft bright ellipse somewhere on the card.
    const cx = between(0.2, 0.8) * W, cy = between(0.2, 0.8) * H;
    layers.push({ input: svg(W, H, `<defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="${cx}" cy="${cy}" rx="${between(60, 140)}" ry="${between(40, 100)}" fill="url(#g)"/>`) });
  }
  if (i % 4 === 0) {
    // Sleeve: a faint diagonal gloss band over the whole card.
    layers.push({ input: svg(W, H, `<defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0.35" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.28"/><stop offset="0.65" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/>`) });
  }
  let face = sharp(src).resize(W, H, { fit: 'fill' }).removeAlpha()
    .linear([gain, gain, gain], [t, 0, -t]);
  if (layers.length) face = sharp(await face.toBuffer()).composite(layers);
  // A tilted card: rotation plus a slight squash stands in for perspective.
  const tilt = between(-8, 8);
  const squash = between(0.94, 1);
  const tilted = await sharp(await face.png().toBuffer())
    .resize(W, Math.round(H * squash), { fit: 'fill' })
    .ensureAlpha()
    .rotate(tilt, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const BW = 1500, BH = 1800;
  const bg = { r: Math.round(between(40, 200)), g: Math.round(between(40, 190)), b: Math.round(between(40, 180)) };
  const scale = between(0.62, 0.8) * (BH * 0.88) / H;
  const meta = await sharp(tilted).metadata();
  const cw = Math.round(meta.width * scale), ch = Math.round(meta.height * scale);
  const placed = await sharp(tilted).resize(cw, ch).toBuffer();
  let photo = sharp({ create: { width: BW, height: BH, channels: 3, background: bg } })
    .composite([{ input: placed, left: Math.round((BW - cw) / 2 + between(-40, 40)), top: Math.round((BH - ch) / 2 + between(-40, 40)) }]);
  const blur = between(0, 1.5);
  photo = sharp(await photo.png().toBuffer());
  if (blur > 0.3) photo = photo.blur(blur);
  const file = `synth/${String(i).padStart(2, '0')}_${card.id.replace(/[^\w.-]/g, '_')}.jpg`;
  await photo.jpeg({ quality: 85 }).toFile(join(ROOT, file));
  return file;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const labels = {};
  // Existing hand-made photos are named like photo_sv_sv03.5_006.jpg → sv03.5-006.
  for (const f of await readdir(ROOT)) {
    const m = f.match(/^(?:photo|hi)_[^_]+_(.+)_([^_]+)\.jpe?g$/);
    if (m) labels[f] = `${m[1]}-${m[2]}`;
  }
  const cards = await pickCards();
  let i = 0;
  for (const c of cards) {
    const file = await render(c, i++).catch((e) => console.warn(`skip ${c.id}: ${e.message}`));
    if (file) labels[file] = c.id;
  }
  // Owner photos: public/__test/owner/labels.json, if present, is merged in.
  try {
    const owner = JSON.parse(await readFile(join(ROOT, 'owner/labels.json'), 'utf8'));
    for (const [f, id] of Object.entries(owner)) labels[`owner/${f}`] = id;
  } catch {}
  await writeFile(join(ROOT, 'labels.json'), JSON.stringify(labels, null, 2));
  console.log(`${Object.keys(labels).length} labelled photos (${cards.length} synthetic)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
