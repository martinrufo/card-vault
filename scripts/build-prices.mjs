#!/usr/bin/env node
// Builds the sealed catalog and TCGplayer price history from tcgcsv.com (Pokémon is category 3).
//   node scripts/build-prices.mjs --out <dir> [--groups 23237,24073] [--backfill [--from 2024-02-08] [--budget-min 240]]
// Writes <out>/sealed.json, <out>/prices/<shard>.json (256 shards by product id) and <out>/prices/meta.json.
// Existing shards in <out> are extended, so the daily run adds one point per day.
// --backfill instead fills past dates from tcgcsv's daily archives (needs `bsdtar`). It stops by itself after
// --budget-min minutes and writes what it has; a re-run picks up the dates still missing.
import { mkdir, readFile, writeFile, readdir, rm, mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { SHARDS, shardOf, emptyHistory, addDay, compact, sealedRows, carryFailedSealed } from '../src/lib/history.js';
import { backfillLoop } from './lib/backfill.mjs';

const BASE = 'https://tcgcsv.com';
const CAT = 3;
const CONCURRENCY = 4;
const RETRIES = 4; // first try + 3 retries
const MAX_FAILED_SHARE = 0.1;
const DAY_MS = 24 * 3600 * 1000;
// tcgcsv blocks generic user agents and asks each app to name itself.
const HEADERS = { 'User-Agent': 'card-vault-prices/1.0' };

function args(argv) {
  const out = { backfill: false, from: '2024-02-08', budgetMin: Infinity };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--out' || k === '--from') out[k.slice(2)] = argv[++i];
    else if (k === '--groups') out.groups = new Set(argv[++i].split(',').map(Number));
    else if (k === '--backfill') out.backfill = true;
    else if (k === '--budget-min') out.budgetMin = Number(argv[++i]);
    else throw new Error(`Unknown argument ${k}`);
  }
  if (!out.out) throw new Error('Usage: build-prices.mjs --out <dir> [--groups a,b] [--backfill [--from YYYY-MM-DD]]');
  return out;
}

async function fetchRetry(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return res;
    } catch (e) {
      if (attempt >= RETRIES) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function getJson(url) {
  const res = await fetchRetry(url);
  if (!res) throw new Error(`404 ${url}`);
  return res.json();
}

async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) {
      const item = list[i++];
      await fn(item);
    }
  }));
}

const shardNames = () => Array.from({ length: SHARDS }, (_, i) => i.toString(16).padStart(2, '0'));

async function loadShards(dir) {
  const shards = new Map();
  for (const name of shardNames()) {
    try {
      shards.set(name, JSON.parse(await readFile(join(dir, 'prices', `${name}.json`), 'utf8')));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      shards.set(name, emptyHistory());
    }
  }
  return shards;
}

async function writeShards(dir, shards, updated) {
  await mkdir(join(dir, 'prices'), { recursive: true });
  for (const [name, hist] of shards) await writeFile(join(dir, 'prices', `${name}.json`), JSON.stringify(hist));
  await writeFile(join(dir, 'prices', 'meta.json'), JSON.stringify({ v: 1, updated, shards: SHARDS }));
}

/** Add one date's price rows to every shard (shards without rows still get the date). */
function addDate(shards, date, rows) {
  const byShard = new Map();
  for (const r of rows) {
    const s = shardOf(r.productId);
    if (!byShard.has(s)) byShard.set(s, []);
    byShard.get(s).push(r);
  }
  for (const [name, hist] of shards) shards.set(name, addDay(hist, date, byShard.get(name) || []));
}

const compactAll = (shards, today) => {
  for (const [name, hist] of shards) shards.set(name, compact(hist, today));
};

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

async function daily(opts) {
  const updatedRes = await fetchRetry(`${BASE}/last-updated.txt`);
  const date = (await updatedRes.text()).trim().slice(0, 10);
  const groups = (await getJson(`${BASE}/tcgplayer/${CAT}/groups`)).results
    .filter((g) => !opts.groups || opts.groups.has(g.groupId));
  const rows = [];
  const sealed = [];
  const failed = [];
  const failedNames = new Set();
  await pool(groups, CONCURRENCY, async (g) => {
    try {
      const [products, prices] = await Promise.all([
        getJson(`${BASE}/tcgplayer/${CAT}/${g.groupId}/products`),
        getJson(`${BASE}/tcgplayer/${CAT}/${g.groupId}/prices`),
      ]);
      rows.push(...prices.results);
      sealed.push(...sealedRows(products.results, prices.results, g));
    } catch (e) {
      failed.push(g.groupId);
      failedNames.add(g.name);
      console.warn(`Skipping group ${g.groupId} (${g.name}): ${e.message}`);
    }
  });
  if (failed.length > groups.length * MAX_FAILED_SHARE) {
    console.error(`${failed.length} of ${groups.length} groups failed; not writing anything.`);
    process.exit(1);
  }
  if (failedNames.size) {
    // Today's run can't rebuild a failed group, so keep yesterday's sealed rows for it.
    let previous = [];
    try {
      previous = JSON.parse(await readFile(join(opts.out, 'sealed.json'), 'utf8')).items || [];
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    sealed.push(...carryFailedSealed(previous, sealed, failedNames));
  }
  const shards = await loadShards(opts.out);
  addDate(shards, date, rows);
  compactAll(shards, date);
  await writeShards(opts.out, shards, date);
  sealed.sort((a, b) => a.set.localeCompare(b.set) || a.name.localeCompare(b.name));
  await writeFile(join(opts.out, 'sealed.json'), JSON.stringify({ v: 1, updated: date, items: sealed }));
  console.log(`${date}: ${rows.length} prices, ${sealed.length} sealed items, ${failed.length} groups skipped`);
}

async function backfill(opts) {
  const updatedRes = await fetchRetry(`${BASE}/last-updated.txt`);
  const today = (await updatedRes.text()).trim().slice(0, 10);
  const t = Date.parse(`${today}T00:00:00Z`);
  const shards = await loadShards(opts.out);
  const have = new Set(shards.get('00').dates);
  const dates = [];
  for (let ms = Date.parse(`${opts.from}T00:00:00Z`); ms <= t; ms += DAY_MS) {
    const recent = t - ms <= 90 * DAY_MS;
    if (recent || new Date(ms).getUTCDay() === 1) dates.push(isoDay(ms));
  }
  const todo = dates.filter((d) => !have.has(d));
  console.log(`Backfilling ${todo.length} dates (${dates.length - todo.length} already present)`);
  const tmp = await mkdtemp(join(tmpdir(), 'cv-prices-'));
  const started = Date.now();
  let result;
  try {
    result = await backfillLoop(todo, {
      deadline: started + opts.budgetMin * 60 * 1000,
      loadDay: async (date) => {
        const res = await fetchRetry(`${BASE}/archive/tcgplayer/prices-${date}.ppmd.7z`);
        if (!res) return null;
        const file = join(tmp, 'a.7z');
        const out = join(tmp, 'x');
        try {
          await writeFile(file, Buffer.from(await res.arrayBuffer()));
          await mkdir(out, { recursive: true });
          execFileSync('bsdtar', ['-xf', file, '-C', out, `${date}/${CAT}`]);
          const dir = join(out, date, String(CAT));
          const rows = [];
          for (const g of existsSync(dir) ? await readdir(dir) : []) {
            if (opts.groups && !opts.groups.has(Number(g))) continue;
            try {
              rows.push(...JSON.parse(await readFile(join(dir, g, 'prices'), 'utf8')).results);
            } catch (e) {
              console.warn(`${date} group ${g}: ${e.message}`);
            }
          }
          return rows;
        } finally {
          await rm(out, { recursive: true, force: true });
          await rm(file, { force: true });
        }
      },
      onDay: (date, rows) => addDate(shards, date, rows),
      checkpoint: async (n) => {
        await writeShards(opts.out, shards, today); // keep progress locally if the process dies
        console.log(`${n}/${todo.length}`);
      },
    });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  compactAll(shards, today);
  await writeShards(opts.out, shards, today);
  console.log(`Backfilled ${result.done} dates, skipped ${result.skipped}${result.stopped ? '; stopped at the time budget, run again for the rest' : ''}`);
}

const opts = args(process.argv.slice(2));
await mkdir(opts.out, { recursive: true });
await (opts.backfill ? backfill(opts) : daily(opts));
