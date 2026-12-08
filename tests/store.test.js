import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  listItems, addItem, updateItem, removeItem, changeVariant, adjustQty, getSettings, setSettings,
  exportJSON, markExported, importJSON, needsBackupReminder, getCachedCard, putCachedCard, ImportError, _clearAll, addSealed, getItem,
} from '../src/lib/store.js';

const card = (id = 'swsh3-136') => ({
  id, name: 'Furret', number: '136', thumb: 't.webp', image: 'i.webp',
  set: { id: 'swsh3', name: 'Darkness Ablaze', official: 189 }, pricing: null, fetchedAt: new Date().toISOString(),
});

beforeEach(async () => { await _clearAll(); });

describe('portfolio items', () => {
  it('adds a card and increments qty for the same card + variant', async () => {
    await addItem(card(), 'normal');
    const again = await addItem(card(), 'normal');
    expect(again.qty).toBe(2);
    const items = await listItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ cardId: 'swsh3-136', variant: 'normal', qty: 2, name: 'Furret', setName: 'Darkness Ablaze', number: '136' });
  });
  it('keeps different variants apart', async () => {
    await addItem(card(), 'normal');
    await addItem(card(), 'reverse-holofoil');
    expect(await listItems()).toHaveLength(2);
  });
  it('updates and removes', async () => {
    await addItem(card(), 'normal');
    await updateItem('swsh3-136|normal', { qty: 5, psa10Price: 40 });
    expect((await listItems())[0]).toMatchObject({ qty: 5, psa10Price: 40 });
    await removeItem('swsh3-136|normal');
    expect(await listItems()).toEqual([]);
  });
});

describe('adjustQty', () => {
  it('applies every tap, even when taps overlap', async () => {
    await addItem(card(), 'normal');
    await Promise.all([adjustQty('swsh3-136|normal', 1), adjustQty('swsh3-136|normal', 1)]);
    expect((await listItems())[0].qty).toBe(3);
  });
  it('never goes below 1 (removal is a separate, confirmed step)', async () => {
    await addItem(card(), 'normal');
    expect((await adjustQty('swsh3-136|normal', -1)).qty).toBe(1);
  });
});

describe('import of hand-edited backups', () => {
  it('fills in missing fields so sorting and display keep working', async () => {
    await importJSON(JSON.stringify({ app: 'card-vault', version: 1, items: [{ cardId: 'swsh3-136', variant: 'normal', qty: 2 }] }));
    expect((await listItems())[0]).toMatchObject({ name: 'swsh3-136', number: '', setName: null, thumb: null });
    expect(typeof (await listItems())[0].addedAt).toBe('string');
  });
});

describe('changeVariant', () => {
  it('moves an entry to another version, keeping its details', async () => {
    await addItem(card(), 'normal');
    await updateItem('swsh3-136|normal', { notes: 'binder 2', myValue: 3 });
    const moved = await changeVariant('swsh3-136|normal', 'reverse-holofoil');
    expect(moved).toMatchObject({ variant: 'reverse-holofoil', qty: 1, notes: 'binder 2', myValue: 3 });
    expect((await listItems()).map((i) => i.variant)).toEqual(['reverse-holofoil']);
  });
  it('merges quantities when that version is already in the portfolio', async () => {
    await addItem(card(), 'normal');
    await addItem(card(), 'normal');
    await addItem(card(), 'reverse-holofoil');
    const merged = await changeVariant('swsh3-136|normal', 'reverse-holofoil');
    expect(merged.qty).toBe(3);
    expect(await listItems()).toHaveLength(1);
  });
  it('keeps notes, values, wear and centering when merging into an existing version', async () => {
    await addItem(card(), 'normal');
    const centering = { front: { lr: [55, 45], tb: [50, 50] }, ceiling: 9, wear: 'minor', thumb: 'data:image/jpeg;base64,x' };
    await updateItem('swsh3-136|normal', {
      notes: 'binder 2', myValue: 3, psa10Price: 40, psa9Price: 20, wear: 'minor', centering,
    });
    await addItem(card(), 'reverse-holofoil');
    const merged = await changeVariant('swsh3-136|normal', 'reverse-holofoil');
    expect(merged).toMatchObject({
      variant: 'reverse-holofoil', qty: 2, notes: 'binder 2', myValue: 3,
      psa10Price: 40, psa9Price: 20, wear: 'minor', centering,
    });
  });
  it('keeps notes and value when the existing version was saved blank in the editor', async () => {
    await addItem(card(), 'normal');
    await updateItem('swsh3-136|normal', { notes: 'binder 2', myValue: 3 });
    await addItem(card(), 'reverse-holofoil');
    // What the Vault editor writes when its notes and value fields are left empty.
    await updateItem('swsh3-136|reverse-holofoil', { notes: undefined, myValue: null });
    const merged = await changeVariant('swsh3-136|normal', 'reverse-holofoil');
    expect(merged).toMatchObject({ qty: 2, notes: 'binder 2', myValue: 3 });
  });
  it('keeps the existing version\'s own notes when both have one', async () => {
    await addItem(card(), 'normal');
    await updateItem('swsh3-136|normal', { notes: 'old', myValue: 3 });
    await addItem(card(), 'reverse-holofoil');
    await updateItem('swsh3-136|reverse-holofoil', { notes: 'kept', myValue: 5 });
    const merged = await changeVariant('swsh3-136|normal', 'reverse-holofoil');
    expect(merged).toMatchObject({ notes: 'kept', myValue: 5 });
  });
});

describe('settings', () => {
  it('defaults the grading fee to $25', async () => {
    expect(await getSettings()).toEqual({ fee: 25, lastExportAt: null, piKey: null, piKeyBad: false, piUsage: { month: null, n: 0 }, piMatch: {} });
    await setSettings({ fee: 30 });
    expect((await getSettings()).fee).toBe(30);
  });
});

describe('export / import', () => {
  it('round-trips the portfolio', async () => {
    await addItem(card(), 'normal');
    await addItem(card('sv1-25'), 'holofoil');
    const json = await exportJSON();
    const parsed = JSON.parse(json);
    expect(parsed).toMatchObject({ app: 'card-vault', version: 1 });
    await _clearAll();
    expect(await importJSON(json)).toEqual({ imported: 2 });
    expect((await listItems()).map((i) => i.cardId).sort()).toEqual(['sv1-25', 'swsh3-136']);
  });
  it('round-trips manual PokeInvest matches but never the API key', async () => {
    await addItem(card(), 'normal');
    await setSettings({ piMatch: { 'swsh3-136': 'pi_45353' }, piKey: 'secret-key' });
    const json = await exportJSON();
    expect(JSON.parse(json).settings).toEqual({ fee: 25, piMatch: { 'swsh3-136': 'pi_45353' } });
    expect(json).not.toContain('secret-key');
    await _clearAll();
    await importJSON(json);
    expect((await getSettings()).piMatch).toEqual({ 'swsh3-136': 'pi_45353' });
  });
  it('rejects bad files and leaves the portfolio alone', async () => {
    await addItem(card(), 'normal');
    await expect(importJSON('not json')).rejects.toBeInstanceOf(ImportError);
    await expect(importJSON('{"app":"other","version":1,"items":[]}')).rejects.toBeInstanceOf(ImportError);
    await expect(importJSON('{"app":"card-vault","version":2,"items":[]}')).rejects.toBeInstanceOf(ImportError);
    await expect(importJSON('{"app":"card-vault","version":1,"items":[{"qty":1}]}')).rejects.toBeInstanceOf(ImportError);
    expect(await listItems()).toHaveLength(1);
  });
  it('does not call an older or unknown backup newer', async () => {
    const older = await importJSON('{"app":"card-vault","version":0,"items":[]}').catch((e) => e);
    expect(older.message).toContain('older or unknown');
    const unknown = await importJSON('{"app":"card-vault","items":[]}').catch((e) => e);
    expect(unknown.message).toContain('older or unknown');
    const newer = await importJSON('{"app":"card-vault","version":2,"items":[]}').catch((e) => e);
    expect(newer.message).toContain('newer');
  });
});

describe('needsBackupReminder', () => {
  it('is false with nothing to back up', async () => {
    expect(await needsBackupReminder()).toBe(false);
  });
  it('building a backup alone does not count as backing up', async () => {
    await addItem(card(), 'normal');
    await exportJSON();
    expect(await needsBackupReminder()).toBe(true);
  });
  it('is true until a backup is marked done, then again after 7 days (Safari can clear data after 7)', async () => {
    await addItem(card(), 'normal');
    expect(await needsBackupReminder()).toBe(true);
    await markExported();
    expect(await needsBackupReminder()).toBe(false);
    const day = 24 * 3600 * 1000;
    expect(await needsBackupReminder(new Date(Date.now() + 6 * day))).toBe(false);
    expect(await needsBackupReminder(new Date(Date.now() + 7.5 * day))).toBe(true);
  });
  it('reminds after 10 new cards since the last backup, even within 7 days', async () => {
    await addItem(card('first'), 'normal');
    await new Promise((r) => setTimeout(r, 5));
    await markExported();
    await new Promise((r) => setTimeout(r, 5));
    for (let i = 0; i < 9; i++) await addItem(card('new' + i), 'normal');
    expect(await needsBackupReminder()).toBe(false);
    await addItem(card('new9'), 'normal');
    expect(await needsBackupReminder()).toBe(true);
  });
});

describe('card cache', () => {
  it('returns cards fetched today and drops older ones', async () => {
    await putCachedCard(card());
    expect((await getCachedCard('swsh3-136')).name).toBe('Furret');
    await putCachedCard({ ...card('old-1'), fetchedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString() });
    expect(await getCachedCard('old-1')).toBeNull();
    expect(await getCachedCard('missing')).toBeNull();
  });
  it('can return stale cards when asked (offline fallback)', async () => {
    await putCachedCard({ ...card('old-1'), fetchedAt: '2020-01-01T00:00:00Z' });
    expect((await getCachedCard('old-1', { allowStale: true })).id).toBe('old-1');
  });
});

describe('graded entries', () => {
  it('keeps a graded copy apart from the raw card', async () => {
    await addItem(card(), 'normal', { company: 'PSA', grade: 9 });
    await addItem(card(), 'normal');
    const items = await listItems();
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.grade)).toMatchObject({ grade: { company: 'PSA', grade: 9 }, qty: 1 });
  });
  it('bumps qty for the same graded card', async () => {
    await addItem(card(), 'normal', { company: 'PSA', grade: 9 });
    const again = await addItem(card(), 'normal', { company: 'PSA', grade: 9 });
    expect(again.qty).toBe(2);
  });
  it('keeps the grade when the version changes', async () => {
    await addItem(card(), 'normal', { company: 'CGC', grade: 9.5 });
    const moved = await changeVariant('swsh3-136|normal|CGC-9.5', 'reverse-holofoil');
    expect(moved.grade).toEqual({ company: 'CGC', grade: 9.5 });
    expect((await listItems()).map((i) => i.variant)).toEqual(['reverse-holofoil']);
  });
  it('imports a v1 backup (no grade fields) with the same keys', async () => {
    const v1 = { app: 'card-vault', version: 1, items: [{ cardId: 'swsh3-136', variant: 'normal', qty: 2, name: 'Furret', number: '136' }] };
    await importJSON(JSON.stringify(v1));
    const again = await addItem(card(), 'normal');
    expect(again.qty).toBe(3);
    expect(await listItems()).toHaveLength(1);
  });
});

describe('sealed entries', () => {
  it('addSealed adds and bumps qty under tcgp key', async () => {
    const s = { id: 517045, name: '151 Booster Bundle', set: 'SV: Scarlet & Violet 151', image: 'https://x.jpg' };
    await addSealed(s);
    const it = await addSealed(s);
    expect(it).toMatchObject({ kind: 'sealed', productId: 517045, cardId: 'tcgp-517045', variant: 'sealed', qty: 2, thumb: 'https://x.jpg', setName: 'SV: Scarlet & Violet 151', number: '' });
    expect(await getItem('tcgp-517045|sealed')).toMatchObject({ qty: 2 });
  });

  it('backup round-trips sealed entries', async () => {
    await addSealed({ id: 1, name: 'ETB', set: 'S', image: null });
    const text = await exportJSON();
    await _clearAll();
    await importJSON(text);
    expect(await getItem('tcgp-1|sealed')).toMatchObject({ kind: 'sealed', productId: 1, qty: 1, name: 'ETB' });
  });
});

describe('settings writes', () => {
  it('concurrent setSettings calls both survive', async () => {
    await Promise.all([setSettings({ fee: 30 }), setSettings({ piKey: 'k' }), setSettings({ eurUsd: { date: 'd', rate: 1.1 } })]);
    expect(await getSettings()).toMatchObject({ fee: 30, piKey: 'k', eurUsd: { date: 'd', rate: 1.1 } });
  });
});
