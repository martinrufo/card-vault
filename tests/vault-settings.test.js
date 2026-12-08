import 'fake-indexeddb/auto';
import { test, expect, beforeEach } from 'vitest';
import { render } from '../src/views/portfolio.js';
import { _clearAll } from '../src/lib/store.js';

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
