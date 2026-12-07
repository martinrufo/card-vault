import { h, toast, usd } from '../ui/dom.js';
import { listItems, updateItem, removeItem, getSettings, setSettings, exportJSON, markExported, importJSON, needsBackupReminder, getCachedCard } from '../lib/store.js';
import { loadCard } from '../lib/cards.js';
import { priceFor, variantLabel } from '../lib/pricing.js';
import { portfolioTotals, itemKey } from '../lib/totals.js';
import { isStandalone, isIOS, storageProtected } from '../lib/platform.js';

const CONCURRENCY = 5;

export async function render(el) {
  let items = await listItems();
  let settings = await getSettings();
  const prices = new Map(); // itemKey -> usd|null
  const fetchedAt = new Map(); // cardId -> ISO
  let staleCount = 0;
  let sort = 'value';
  let filter = '';
  let alive = true;

  const header = h('div');
  const banner = h('div');
  const list = h('div', { class: 'list' });
  const filterInput = h('input', { class: 'input', type: 'search', placeholder: 'Filter by name or set', 'aria-label': 'Filter cards', autocomplete: 'off' });
  filterInput.addEventListener('input', () => {
    filter = filterInput.value.trim().toLowerCase();
    renderList();
  });
  const sortSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Sort' },
    [['value', 'Value'], ['recent', 'Recent'], ['set', 'Set']].map(([k, label]) =>
      h('button', { type: 'button', 'data-k': k, onclick: () => { sort = k; renderList(); } }, label)));

  const feeInput = h('input', { class: 'input num', type: 'number', inputmode: 'decimal', min: '0', step: '1', value: settings.fee, 'aria-label': 'Grading fee in dollars' });
  feeInput.addEventListener('change', async () => {
    const n = parseFloat(feeInput.value);
    if (Number.isFinite(n) && n >= 0) settings = await setSettings({ fee: n });
    feeInput.value = settings.fee;
    toast('Grading fee saved');
  });
  const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  importInput.addEventListener('change', onImport);

  const controls = h('div', { class: 'stack', style: { marginTop: '16px' } }, sortSeg, filterInput);
  const storageLine = h('p', { class: 'small muted', style: { margin: 0 } });
  storageProtected().then((ok) => {
    storageLine.textContent = ok
      ? 'Storage: protected from automatic clearing.'
      : isIOS() && !isStandalone()
        ? 'Storage: Safari may clear it after 7 days without a visit. Add to Home Screen to keep it.'
        : 'Storage: the browser may clear it if space runs low. Keep backups.';
  });
  const settingsPanel = h('div', { class: 'panel stack', style: { marginTop: '24px' } },
    h('h2', {}, 'Settings & backup'),
    h('label', { class: 'field' }, h('span', {}, 'Grading fee per card ($)'), feeInput),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Your portfolio is saved only on this phone. Export a backup now and then.'),
    storageLine,
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: onExport }, 'Export backup'),
      h('button', { class: 'btn', onclick: () => importInput.click() }, 'Import backup')),
    importInput);

  el.append(h('h1', {}, 'Portfolio'), header, banner, controls, list, settingsPanel);

  function renderHeader() {
    const t = portfolioTotals(items, prices);
    const pending = items.filter((it) => !prices.has(itemKey(it))).length;
    const times = [...fetchedAt.values()].map((s) => new Date(s).getTime());
    const asOf = times.length ? new Date(Math.min(...times)) : null;
    header.replaceChildren(...[
      h('div', { class: 'total num' }, usd(t.total)),
      h('div', { class: 'muted small' },
        `${t.cards} card${t.cards === 1 ? '' : 's'}`,
        asOf ? ` · TCGplayer prices as of ${asOf.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '',
        pending ? ` · updating ${pending}…` : ''),
      t.unpriced - pending > 0 ? h('div', { class: 'small', style: { color: 'var(--accent)' } }, `${t.unpriced - pending} card${t.unpriced - pending === 1 ? '' : 's'} unpriced, not in the total`) : null,
      staleCount ? h('div', { class: 'small muted' }, `Offline: ${staleCount} price${staleCount === 1 ? '' : 's'} from an earlier day`) : null,
    ].filter(Boolean));
  }

  async function renderBanner() {
    banner.replaceChildren();
    if (isIOS() && !isStandalone()) {
      banner.append(h('div', { class: 'banner', style: { marginTop: '12px', display: 'block' } },
        h('strong', {}, 'Add Card Vault to your Home Screen. '),
        "In a Safari tab, iOS can erase this site's data after 7 days without a visit; Home Screen apps keep theirs. Tap Share, then Add to Home Screen. ",
        items.length ? 'Cards saved here won\u2019t move over by themselves: export a backup first, then import it in the Home Screen app.' : ''));
    }
    if (await needsBackupReminder()) {
      banner.append(h('div', { class: 'banner', style: { marginTop: '12px' } },
        h('span', {}, "No recent backup. If Safari clears this site's data, your portfolio is gone."),
        h('button', { class: 'btn', style: { minHeight: '36px', flex: '0 0 auto' }, onclick: onExport }, 'Back up')));
    }
  }

  function sorted() {
    const val = (it) => (prices.get(itemKey(it)) ?? -1) * it.qty;
    const rows = items.filter((it) => !filter || `${it.name} ${it.setName ?? ''} ${it.number}`.toLowerCase().includes(filter));
    if (sort === 'value') rows.sort((a, b) => val(b) - val(a));
    if (sort === 'recent') rows.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    if (sort === 'set') rows.sort((a, b) => (a.setName ?? '').localeCompare(b.setName ?? '') || a.number.localeCompare(b.number, undefined, { numeric: true }));
    return rows;
  }

  function renderList() {
    sortSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === sort)));
    controls.hidden = items.length < 2;
    if (!items.length) {
      list.replaceChildren(h('div', { class: 'empty' },
        h('p', {}, 'No cards yet.'),
        h('div', { class: 'stack' },
          h('a', { class: 'btn primary block', href: '#/scan' }, 'Scan your first card'),
          h('button', { class: 'btn block', onclick: () => importInput.click() }, 'Restore from a backup')),
        isStandalone() ? h('p', { class: 'small', style: { marginTop: '12px' } }, 'Used Card Vault in Safari before? Restore that backup here: the Home Screen app keeps its own copy.') : null));
      return;
    }
    list.replaceChildren(...sorted().map(row));
  }

  function row(it) {
    const key = itemKey(it);
    const p = prices.get(key);
    const known = prices.has(key);
    const stop = (fn) => (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
    return h('a', { class: 'item', href: `#/card/${encodeURIComponent(it.cardId)}?variant=${encodeURIComponent(it.variant)}` },
      it.thumb ? h('img', { src: it.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
      h('div', {},
        h('div', { class: 'i-name' }, it.name, it.centering ? h('span', { class: 'badge', title: 'Best grade the centering allows' }, `PSA ≤${it.centering.ceiling}`) : null),
        h('div', { class: 'i-meta' }, [it.setName, `#${it.number}`, variantLabel(it.variant)].filter(Boolean).join(' · ')),
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': `One less ${it.name}`, onclick: stop(() => changeQty(it, -1)) }, '−'),
          h('span', { class: 'num', 'aria-label': 'Quantity' }, it.qty),
          h('button', { type: 'button', 'aria-label': `One more ${it.name}`, onclick: stop(() => changeQty(it, 1)) }, '+'))),
      h('div', { class: 'i-val num' },
        !known ? h('span', { class: 'muted' }, '…') : typeof p === 'number' ? usd(p * it.qty) : h('span', { class: 'muted small' }, 'No price'),
        typeof p === 'number' && it.qty > 1 ? h('div', { class: 'muted small' }, `${usd(p)} ea`) : null));
  }

  async function changeQty(it, d) {
    const next = it.qty + d;
    const key = itemKey(it);
    if (next <= 0) {
      if (!confirm(`Remove ${it.name} (${variantLabel(it.variant)}) from your portfolio?`)) return;
      await removeItem(key);
    } else {
      await updateItem(key, { qty: next });
    }
    items = await listItems();
    refreshAll();
  }

  function refreshAll() {
    renderHeader();
    renderList();
    renderBanner();
    rebuildBackup();
  }

  function applyCard(card, stale) {
    fetchedAt.set(card.id, card.fetchedAt);
    if (stale) staleCount++;
    for (const it of items.filter((x) => x.cardId === card.id)) {
      const p = priceFor(card, it.variant);
      prices.set(itemKey(it), p ? p.usd : null);
    }
  }

  async function loadPrices() {
    const ids = [...new Set(items.map((it) => it.cardId))];
    const queue = [];
    for (const id of ids) {
      const hit = await getCachedCard(id);
      if (hit) applyCard(hit, false);
      else queue.push(id);
    }
    refreshAll();
    let i = 0;
    let lastPaint = 0;
    const worker = async () => {
      while (alive && i < queue.length) {
        const id = queue[i++];
        try {
          const { card, stale } = await loadCard(id);
          applyCard(card, stale);
        } catch {
          for (const it of items.filter((x) => x.cardId === id)) prices.set(itemKey(it), null);
        }
        if (alive && performance.now() - lastPaint > 250) {
          lastPaint = performance.now();
          renderHeader();
          renderList();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    if (alive) {
      renderHeader();
      renderList();
    }
  }

  // Built ahead of time so the share sheet opens straight from the tap (iOS needs the user gesture).
  let backupText = null;
  const rebuildBackup = () => exportJSON().then((t) => (backupText = t));

  async function onExport() {
    const json = backupText ?? (await exportJSON());
    const name = `card-vault-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([json], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Card Vault backup' });
      } else {
        const a = h('a', { href: URL.createObjectURL(file), download: name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      await markExported();
      toast('Backup exported');
    } catch (e) {
      // Cancelled or failed: not a backup, keep reminding.
      if (e?.name !== 'AbortError') toast("Couldn't export");
    }
    renderBanner();
  }

  async function onImport() {
    const f = importInput.files?.[0];
    importInput.value = '';
    if (!f) return;
    if (items.length && !confirm(`Replace your ${items.length} portfolio entr${items.length === 1 ? 'y' : 'ies'} with this backup?`)) return;
    try {
      const { imported } = await importJSON(await f.text());
      items = await listItems();
      settings = await getSettings();
      feeInput.value = settings.fee;
      prices.clear();
      toast(`Imported ${imported} entr${imported === 1 ? 'y' : 'ies'}`);
      refreshAll();
      loadPrices();
    } catch (e) {
      toast(e?.name === 'ImportError' ? e.message : "Couldn't import that file");
    }
  }

  refreshAll();
  loadPrices();
  return () => {
    alive = false;
  };
}
