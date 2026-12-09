import 'fake-indexeddb/auto';
import { test, expect, beforeEach } from 'vitest';
import { render } from '../src/views/portfolio.js';
import { _clearAll, addItem } from '../src/lib/store.js';

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
beforeEach(async () => { await _clearAll(); });

test('PokeInvest settings line reads cleanly without a key', async () => {
  const el = document.createElement('div');
  document.body.replaceChildren(el, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el);
  await flush();
  expect(el.textContent).toContain('Without a key, graded prices are the ones you type in.');
  expect(el.textContent).toContain('Get a free key');
  expect(el.textContent).not.toContain('null');
});

test('backup banner renders once even when refreshes overlap', async () => {
  // One card, never backed up: the reminder is due. render() refreshes twice in
  // quick succession (initial paint + price load), which used to stack two banners.
  await addItem({ id: 'base1-4', name: 'Charizard', number: '4', set: { name: 'Base' }, pricing: {} }, 'holofoil');
  const el = document.createElement('div');
  document.body.replaceChildren(el, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el);
  await flush();
  const banners = [...el.querySelectorAll('.banner')].filter((b) => b.textContent.includes('No recent backup'));
  expect(banners).toHaveLength(1);
});

test('dismissing the backup banner snoozes it across renders', async () => {
  localStorage.clear();
  await addItem({ id: 'base1-4', name: 'Charizard', number: '4', set: { name: 'Base' }, pricing: {} }, 'holofoil');
  const el = document.createElement('div');
  document.body.replaceChildren(el, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el);
  await flush();
  const dismiss = el.querySelector('[aria-label="Dismiss backup reminder for a week"]');
  expect(dismiss).toBeTruthy();
  dismiss.click();
  await flush();
  expect(el.textContent).not.toContain('No recent backup');
  // A fresh render (next visit) stays snoozed.
  const el2 = document.createElement('div');
  document.body.replaceChildren(el2, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el2);
  await flush();
  expect(el2.textContent).not.toContain('No recent backup');
  localStorage.clear();
});

test('settings start collapsed on an empty Vault, open with cards', async () => {
  const el = document.createElement('div');
  document.body.replaceChildren(el, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el);
  await flush();
  expect(el.querySelector('.settings-details').open).toBe(false);

  await addItem({ id: 'base1-4', name: 'Charizard', number: '4', set: { name: 'Base' }, pricing: {} }, 'holofoil');
  const el2 = document.createElement('div');
  document.body.replaceChildren(el2, Object.assign(document.createElement('div'), { id: 'toast' }));
  await render(el2);
  await flush();
  expect(el2.querySelector('.settings-details').open).toBe(true);
});
