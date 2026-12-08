import { h } from '../ui/dom.js';
import { searchCards } from '../lib/tcgdex.js';
import { priceFor, defaultVariant } from '../lib/pricing.js';
import { usd } from '../ui/dom.js';
import { loadSealed, searchSealed } from '../lib/pricedata.js';

const PLACEHOLDER = { cards: 'Name or number, e.g. Pikachu 25/102', sealed: 'e.g. 151 booster bundle, Prismatic ETB' };

export function render(el, params) {
  let kind = params.kind === 'sealed' ? 'sealed' : 'cards';
  const input = h('input', {
    class: 'input',
    type: 'search',
    placeholder: PLACEHOLDER[kind],
    enterkeyhint: 'search',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value: params.q || '',
    'aria-label': 'Search',
  });
  const kinds = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to search' },
    [['cards', 'Cards'], ['sealed', 'Sealed']].map(([k, label]) =>
      h('button', { type: 'button', 'data-k': k, onclick: () => setKind(k) }, label)));
  const paintKinds = () => kinds.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === kind)));
  function setKind(k) {
    if (k === kind) return;
    kind = k;
    input.placeholder = PLACEHOLDER[kind];
    paintKinds();
    run();
  }
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const results = h('div', { class: 'grid' });
  const moreBtn = h('button', { class: 'btn block', style: { marginTop: '16px' }, onclick: () => showMore() });
  let seq = 0;
  let all = [];
  let shown = 0;
  const PAGE = 40;

  function showMore() {
    const next = all.slice(shown, shown + PAGE);
    results.append(...next.map(kind === 'sealed' ? sealedTile : tile));
    shown += next.length;
    moreBtn.hidden = shown >= all.length;
    moreBtn.textContent = `Show more (${all.length - shown} left)`;
  }

  async function run() {
    const q = input.value.trim();
    const id = ++seq;
    if (q.length < 2) {
      results.replaceChildren();
      moreBtn.hidden = true;
      status.textContent = kind === 'sealed'
        ? 'Booster boxes, ETBs, bundles, tins and collections.'
        : 'Tip: the number is printed in a bottom corner of the card.';
      return;
    }
    history.replaceState(null, '', `#/search?${kind === 'sealed' ? 'kind=sealed&' : ''}q=${encodeURIComponent(q)}`);
    status.textContent = 'Searching…';
    if (kind === 'sealed') return runSealed(q, id);
    try {
      const found = await searchCards(q);
      if (id !== seq) return;
      status.textContent = !found.length
        ? 'No cards found. Try just the name, or just the number.'
        : found.matched > found.length
          ? `Showing ${found.length} of ${found.matched} cards with this number. Add the name or the total to narrow it down, like "pikachu 25" or "25/102".`
          : `${found.length} result${found.length === 1 ? '' : 's'}${found[0]?.brief ? ' · newest sets first · tap a card for its price' : ''}`;
      shown = 0;
      all = found;
      results.replaceChildren();
      showMore();
    } catch (e) {
      if (id !== seq) return;
      status.replaceChildren(
        h('span', { class: 'error' }, e.offline ? "Couldn't reach the card database. " : 'Search failed. '),
        h('button', { type: 'button', class: 'link-quiet', onclick: run }, 'Retry')
      );
    }
  }

  async function runSealed(q, id) {
    try {
      const catalog = await loadSealed();
      if (id !== seq) return;
      if (!catalog) {
        results.replaceChildren();
        moreBtn.hidden = true;
        status.textContent = "Sealed prices aren't available yet.";
        return;
      }
      const found = searchSealed(catalog, q);
      status.textContent = found.length ? `${found.length} result${found.length === 1 ? '' : 's'}` : 'No sealed products found. Try fewer words, like "151 bundle".';
      shown = 0;
      all = found;
      results.replaceChildren();
      showMore();
    } catch (e) {
      if (id !== seq) return;
      results.replaceChildren();
      moreBtn.hidden = true;
      status.replaceChildren(
        h('span', { class: 'error' }, e.offline ? 'Offline. Sealed search needs the price file once. ' : 'Sealed search failed. '),
        h('button', { type: 'button', class: 'link-quiet', onclick: run }, 'Retry')
      );
    }
  }

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 350);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(timer);
      input.blur();
      run();
    }
  });

  moreBtn.hidden = true;
  paintKinds();
  el.append(h('h1', {}, 'Search'), h('div', { class: 'stack' }, input, kinds, status, results), moreBtn);
  run();
  if (!params.q) setTimeout(() => input.focus(), 50);
  return () => clearTimeout(timer);
}

function tile(c) {
  const p = c.brief ? null : priceFor(c, defaultVariant(c));
  return h(
    'a',
    { class: 'tile', href: `#/card/${encodeURIComponent(c.id)}` },
    c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
    h('div', { class: 't-name' }, c.name),
    h('div', { class: 't-meta num' }, [c.set?.name || c.set?.id, c.number].filter(Boolean).join(' · '), p ? ` · ${usd(p.usd)}` : '')
  );
}

function sealedTile(s) {
  return h(
    'a',
    { class: 'tile sealed', href: `#/sealed/${s.id}` },
    s.image ? h('img', { src: s.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
    h('div', { class: 't-name' }, s.name),
    h('div', { class: 't-meta num' }, s.set, typeof s.cents === 'number' ? ` · ${usd(s.cents / 100)}` : '')
  );
}
