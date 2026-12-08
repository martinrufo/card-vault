import 'fake-indexeddb/auto';
import { test, expect, vi, beforeEach } from 'vitest';
import SAMPLE from './fixtures/pi-prices.json';
import { getPiPrices, gradeOf, setPiKey, piUsage, searchPi, piCachedAt, _clearPi } from '../src/lib/pokeinvest.js';
import { _clearAll, setSettings, getSettings } from '../src/lib/store.js';

const ok = () => vi.fn(async () => Response.json(SAMPLE));
const status = (n) => vi.fn(async () => new Response('', { status: n }));
const DEC7 = new Date('2026-12-07T12:00:00Z');
const days = (n) => new Date(DEC7.getTime() + n * 864e5);

beforeEach(async () => { await _clearAll(); await _clearPi(); });

test('no key makes no call', async () => {
  const f = vi.fn();
  expect(await getPiPrices(502558, { fetchFn: f })).toEqual({ status: 'nokey' });
  expect(f).not.toHaveBeenCalled();
});

test('ok response is trimmed, cached 7 days, counted once', async () => {
  await setPiKey(' k ');
  const f = ok();
  const a = await getPiPrices(502558, { fetchFn: f, now: DEC7 });
  const b = await getPiPrices(502558, { fetchFn: f, now: days(6) });
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0][0]).toBe('https://www.pokeinvest.io/api/prices/502558');
  expect(f.mock.calls[0][1].headers['X-API-Key']).toBe('k');
  expect(a.status).toBe('ok');
  expect(a.data).toMatchObject({ name: 'Charizard ex #006', setName: 'Scarlet & Violet 151', pageUrl: SAMPLE.page_url });
  expect(a.data.ungraded).toEqual({ medianUsd: 8.4, sales: 140, windowDays: 30, newestSale: { date: '2026-12-06', usd: 8.1 } });
  expect(gradeOf(a.data, 'psa', 10)).toEqual({ grader: 'PSA', grade: 10, medianUsd: 61.5, lowUsd: 52, highUsd: 75, sales: 23, windowDays: 30, newestDate: '2026-11-30' });
  expect(gradeOf(a.data, 'BGS', 10)).toBeNull();
  expect(b.data).toEqual(a.data);
  expect((await piUsage(days(6))).used).toBe(1);
});

test('cache expires after 7 days', async () => {
  await setPiKey('k');
  const f = ok();
  await getPiPrices(502558, { fetchFn: f, now: DEC7 });
  await getPiPrices(502558, { fetchFn: f, now: days(8) });
  expect(f).toHaveBeenCalledTimes(2);
});

test('404 is cached as none', async () => {
  await setPiKey('k');
  const f = status(404);
  expect((await getPiPrices(1, { fetchFn: f, now: DEC7 })).status).toBe('none');
  expect((await getPiPrices(1, { fetchFn: f, now: days(1) })).status).toBe('none');
  expect(f).toHaveBeenCalledTimes(1);
});

test('401 marks the key bad and stops calling', async () => {
  await setPiKey('bad');
  const f = status(401);
  expect((await getPiPrices(1, { fetchFn: f })).status).toBe('badkey');
  expect((await getPiPrices(2, { fetchFn: f })).status).toBe('badkey');
  expect(f).toHaveBeenCalledTimes(1);
  await setPiKey('good');
  expect((await getSettings()).piKeyBad).toBe(false);
});

test('429 stops automatic calls', async () => {
  await setPiKey('k');
  const f = status(429);
  expect((await getPiPrices(1, { fetchFn: f, now: DEC7 })).status).toBe('limit');
  expect((await getPiPrices(2, { fetchFn: f, now: DEC7, auto: true })).status).toBe('limit');
  expect(f).toHaveBeenCalledTimes(1);
  await getPiPrices(3, { fetchFn: f, now: DEC7 }); // on demand still tries
  expect(f).toHaveBeenCalledTimes(2);
});

test('auto calls stop at 900 this month, reset next month', async () => {
  await setPiKey('k');
  await setSettings({ piUsage: { month: '2026-12', n: 900 } });
  const f = ok();
  expect((await getPiPrices(502558, { fetchFn: f, now: DEC7, auto: true })).status).toBe('limit');
  expect(f).not.toHaveBeenCalled();
  expect((await getPiPrices(502558, { fetchFn: f, now: DEC7 })).status).toBe('ok');
  expect(f).toHaveBeenCalledTimes(1);
  expect((await getPiPrices('pi_2', { fetchFn: f, now: new Date('2027-01-01T01:00:00Z'), auto: true })).status).toBe('ok');
  expect(await piUsage(new Date('2027-01-02'))).toEqual({ used: 1, cap: 1000 });
});

test('offline returns stale cached data', async () => {
  await setPiKey('k');
  await getPiPrices(502558, { fetchFn: ok(), now: DEC7 });
  const r = await getPiPrices(502558, { fetchFn: async () => { throw new TypeError('offline'); }, now: days(8) });
  expect(r.status).toBe('offline');
  expect(r.data.name).toBe('Charizard ex #006');
  expect(r.fetchedAt).toBe(DEC7.toISOString());
});

test('searchPi is keyless and not counted', async () => {
  const f = vi.fn(async () => Response.json({ cards: [{ id: 'pi_45353', name: 'Charizard ex #199', number: '199', set: 'Scarlet & Violet 151', type: 'card', page_url: 'x' }] }));
  const r = await searchPi('charizard ex 199', f);
  expect(f.mock.calls[0][0]).toBe('https://www.pokeinvest.io/api/search?q=charizard%20ex%20199&limit=8');
  expect(r).toEqual([{ id: 'pi_45353', name: 'Charizard ex #199', number: '199', set: 'Scarlet & Violet 151', type: 'card' }]);
  expect((await piUsage(DEC7)).used).toBe(0);
});

test('a 200 with an unreadable body is a server error and keeps stale data', async () => {
  await setPiKey('k');
  await getPiPrices(502558, { fetchFn: ok(), now: DEC7 });
  const html = vi.fn(async () => new Response('<html>proxy error</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  const r = await getPiPrices(502558, { fetchFn: html, now: days(8) });
  expect(r.status).toBe('offline');
  expect(r.data.name).toBe('Charizard ex #006');
  expect(r.fetchedAt).toBe(DEC7.toISOString());
  await getPiPrices(502558, { fetchFn: html, now: days(8.5) });
  expect(html).toHaveBeenCalledTimes(1); // the error is cached for a day
});

test('searchPi treats an unreadable body as no results', async () => {
  const f = vi.fn(async () => new Response('<html>proxy error</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  await expect(searchPi('charizard', f)).resolves.toEqual([]);
});

test('a numeric ref that resolves to another product is treated as none', async () => {
  await setPiKey('k');
  const f = vi.fn(async () => Response.json({ ...SAMPLE, tcgplayer_id: 999 }));
  expect((await getPiPrices(502558, { fetchFn: f, now: DEC7 })).status).toBe('none');
  expect((await getPiPrices('pi_45200', { fetchFn: f, now: DEC7 })).status).toBe('ok');
});

test('offline attempts are not counted', async () => {
  await setPiKey('k');
  await getPiPrices(502558, { fetchFn: async () => { throw new TypeError('offline'); }, now: DEC7, auto: true });
  expect((await piUsage(DEC7)).used).toBe(0);
});

test('a server error is counted once and not retried automatically for a day', async () => {
  await setPiKey('k');
  const f = status(500);
  expect((await getPiPrices(502558, { fetchFn: f, now: DEC7, auto: true })).status).toBe('offline');
  await getPiPrices(502558, { fetchFn: f, now: new Date(DEC7.getTime() + 3600e3), auto: true });
  expect(f).toHaveBeenCalledTimes(1);
  expect((await piUsage(DEC7)).used).toBe(1);
  await getPiPrices(502558, { fetchFn: f, now: days(2), auto: true });
  expect(f).toHaveBeenCalledTimes(2);
});

test('piCachedAt reports an expired error as due', async () => {
  await setPiKey('k');
  await getPiPrices(502558, { fetchFn: status(500), now: DEC7 });
  expect(await piCachedAt(502558, DEC7)).toBe(DEC7.toISOString());
  expect(await piCachedAt(502558, days(2))).toBeNull();
});
