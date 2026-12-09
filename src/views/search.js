import { h } from '../ui/dom.js';
import { searchCards } from '../lib/tcgdex.js';
import { priceFor, defaultVariant } from '../lib/pricing.js';
import { usd } from '../ui/dom.js';
import { loadSealed, searchSealed } from '../lib/pricedata.js';
import { loadCard } from '../lib/cards.js';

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
  const chips = h('div', { class: 'chips-row' });
  let sort = 'newest';
  const sortSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Sort results', hidden: true },
    [['newest', 'Newest sets'], ['oldest', 'Oldest sets']].map(([k, label]) =>
      h('button', { type: 'button', 'data-k': k, onclick: () => { sort = k; paintSort(); restart(); } }, label)));
  const paintSort = () => sortSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === sort)));
  const results = h('div', { class: 'grid' });
  // Brief name-search results carry no price; the daily price shards are keyed by
  // TCGplayer productId, which brief results don't have, so price tiles through
  // the same-day card cache instead (cache hits are free, misses cache for the
  // card page and Vault). Prices land tile by tile as they near the viewport.
  const prices = new Map(); // cardId -> usd|null
  const pricing = new Set();
  const moreBtn = h('button', { class: 'btn block', style: { marginTop: '16px' }, onclick: () => showMore() });
  let seq = 0;
  let all = [];
  let shown = 0;
  const PAGE = 40;

  const ordered = () => {
    if (kind !== 'cards' || sort === 'newest') return all;
    return [...all].sort((a, b) =>
      (a.releaseOrder ?? -1) - (b.releaseOrder ?? -1) ||
      String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
  };
  function restart() {
    shown = 0;
    results.replaceChildren();
    showMore();
  }
  function showMore() {
    const next = ordered().slice(shown, shown + PAGE);
    const tiles = next.map(kind === 'sealed' ? sealedTile : (c) => tile(c, prices.get(c.id)));
    results.append(...tiles);
    shown += next.length;
    moreBtn.hidden = shown >= all.length;
    moreBtn.textContent = `Show more (${all.length - shown} left)`;
    if (kind === 'cards') watchTiles(next, tiles);
  }
  // Price a tile only when it nears the viewport, so a 98-result search doesn't
  // fetch 40 card details nobody scrolls to.
  const tileCard = new WeakMap();
  const priceQueue = [];
  let priceWorkers = 0;
  const tileWatcher = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          tileWatcher.unobserve(e.target);
          const c = tileCard.get(e.target);
          if (c) queuePrice(c);
        }
      }, { rootMargin: '600px 0px' })
    : null;
  function watchTiles(batch, tiles) {
    batch.forEach((c, i) => {
      if (!c.brief || prices.has(c.id)) return;
      if (tileWatcher) {
        tileCard.set(tiles[i], c);
        tileWatcher.observe(tiles[i]);
      } else {
        queuePrice(c);
      }
    });
  }
  function queuePrice(c) {
    if (prices.has(c.id) || pricing.has(c.id)) return;
    pricing.add(c.id);
    priceQueue.push(c);
    while (priceWorkers < 5 && priceQueue.length) {
      priceWorkers++;
      priceWorker().finally(() => priceWorkers--);
    }
  }
  async function priceWorker() {
    while (priceQueue.length) {
      const c = priceQueue.shift();
      let price = null;
      try {
        const { card } = await loadCard(c.id);
        price = priceFor(card, defaultVariant(card))?.usd ?? null;
      } catch { /* offline or gone: leave the tile unpriced */ }
      pricing.delete(c.id);
      prices.set(c.id, price);
      if (price == null) continue;
      for (const el of results.querySelectorAll('[data-price-for]')) {
        if (el.dataset.priceFor === c.id) el.textContent = ` · ${usd(price)}`;
      }
    }
  }

  const recents = () => {
    try { return JSON.parse(localStorage.getItem('cv-recent-searches') || '[]'); } catch { return []; }
  };
  function saveRecent(q) {
    try {
      const next = [q, ...recents().filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 6);
      localStorage.setItem('cv-recent-searches', JSON.stringify(next));
    } catch { /* private mode */ }
  }
  function paintChips() {
    const popular = kind === 'sealed' ? ['151 booster bundle', 'Prismatic ETB', 'booster box'] : ['Charizard', 'Pikachu', 'Umbreon', 'Mew'];
    const terms = [...new Set([...recents(), ...popular])].slice(0, 8);
    chips.replaceChildren(...terms.map((t) =>
      h('button', { type: 'button', class: 'search-chip', onclick: () => { input.value = t; run(); } }, t)));
  }

  async function run() {
    const q = input.value.trim();
    const id = ++seq;
    if (q.length < 2) {
      results.replaceChildren();
      moreBtn.hidden = true;
      sortSeg.hidden = true;
      status.textContent = kind === 'sealed'
        ? 'Booster boxes, ETBs, bundles, tins and collections.'
        : 'Tip: the number is printed in a bottom corner of the card.';
      paintChips();
      return;
    }
    chips.replaceChildren();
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
          : `${found.length} result${found.length === 1 ? '' : 's'}${found[0]?.brief ? ' · TCGplayer prices' : ''}`;
      shown = 0;
      all = found;
      sortSeg.hidden = !(found.length > 1 && found.some((c) => c.brief));
      if (found.length) saveRecent(q);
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
      sortSeg.hidden = true;
      if (found.length) saveRecent(q);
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
  paintSort();
  el.append(h('h1', {}, 'Search'), h('div', { class: 'stack' }, input, kinds, sortSeg, status, chips, results), moreBtn);
  run();
  if (!params.q) setTimeout(() => input.focus(), 50);
  return () => clearTimeout(timer);
}

function tile(c, knownPrice) {
  const p = c.brief ? null : priceFor(c, defaultVariant(c));
  const price = p ? p.usd : knownPrice;
  return h(
    'a',
    { class: 'tile', href: `#/card/${encodeURIComponent(c.id)}` },
    c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
    h('div', { class: 't-name' }, c.name),
    h('div', { class: 't-meta num' }, [c.set?.name || c.set?.id, c.number].filter(Boolean).join(' · '),
      h('span', { class: 't-price', 'data-price-for': c.id }, typeof price === 'number' ? ` · ${usd(price)}` : ''))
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
