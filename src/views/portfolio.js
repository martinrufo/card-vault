import { h, toast, usd } from '../ui/dom.js';
import { listItems, updateItem, removeItem, changeVariant, adjustQty, getSettings, setSettings, exportJSON, markExported, importJSON, needsBackupReminder, getCachedCard } from '../lib/store.js';
import { loadCard } from '../lib/cards.js';
import { priceFor, priceVariants, variantLabel } from '../lib/pricing.js';
import { portfolioTotals, itemKey, gradeLabel, isSealedItem } from '../lib/totals.js';
import { loadSealed, sealedById, catalogTime } from '../lib/pricedata.js';
import { setPiKey, piUsage, API as PI_SITE } from '../lib/pokeinvest.js';
import { gradedEntryPrice, refreshGraded } from '../lib/graded.js';
import { isStandalone, isIOS, storageProtected } from '../lib/platform.js';

const CONCURRENCY = 5;
const asOf = (d) => (d ? `as of ${new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : null);

export async function render(el) {
  let items = await listItems();
  let settings = await getSettings();
  const prices = new Map(); // itemKey -> usd|null
  const rawPriced = new Map(); // itemKey -> whether the price is TCGplayer's (vs your own value)
  const updatedAt = new Map(); // cardId -> when TCGplayer last updated its prices (ISO)
  const failed = new Set(); // cardIds that couldn't load (offline, nothing cached)
  const cardsById = new Map(); // cardId -> CardInfo, for the edit sheet's versions
  const gradedInfo = new Map(); // itemKey -> gradedEntryPrice() result for graded entries
  const piResults = new Map(); // itemKey -> PokeInvest answer for graded entries
  const ownValue = (it) => (typeof it.myValue === 'number' ? it.myValue : null);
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
  // PokeInvest key: free, for graded prices. Stays on this phone (not in backups).
  const piInput = h('input', { class: 'input', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: settings.piKey ? 'Key saved' : 'Paste your key', 'aria-label': 'PokeInvest key' });
  const piLine = h('p', { class: 'muted small', style: { margin: 0 } });
  const paintPi = async () => {
    const { used, cap } = await piUsage();
    piLine.replaceChildren(...[
      settings.piKeyBad ? h('span', { class: 'error' }, 'Key not accepted. Check it and save again. ') : null,
      settings.piKey ? `Used ${used} of ${cap.toLocaleString('en-US')} this month. ` : 'Without a key, graded prices are the ones you type in. ',
      h('a', { class: 'tap-link inline', href: `${PI_SITE}/data-api`, target: '_blank', rel: 'noopener' }, 'Get a free key ↗'),
      ' · ',
      h('a', { class: 'tap-link inline', href: PI_SITE, target: '_blank', rel: 'noopener' }, 'Prices by PokeInvest'),
    ].filter(Boolean));
  };
  const savePi = async () => {
    await setPiKey(piInput.value);
    settings = await getSettings();
    piInput.value = '';
    piInput.placeholder = settings.piKey ? 'Key saved' : 'Paste your key';
    toast(settings.piKey ? 'PokeInvest key saved' : 'PokeInvest key removed');
    paintPi();
  };
  paintPi();
  // Collapsed until the Vault has cards: a first-run user shouldn't meet the
  // grading fee and PokeInvest key before they own a card.
  const settingsPanel = h('div', { class: 'panel', style: { marginTop: '24px' } },
    h('details', { class: 'settings-details', open: items.length > 0 },
      h('summary', {}, 'Settings & backup'),
      h('div', { class: 'stack', style: { marginTop: '12px' } },
        h('label', { class: 'field' }, h('span', {}, 'Grading fee per card ($)'), feeInput),
        h('label', { class: 'field' }, h('span', {}, 'PokeInvest key (free, for graded prices)'),
          h('div', { class: 'row' }, piInput, h('button', { class: 'btn', type: 'button', onclick: savePi }, 'Save'))),
        piLine,
        h('p', { class: 'muted small', style: { margin: 0 } }, 'Your Vault is saved only on this phone. Export a backup now and then.'),
        storageLine,
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: onExport }, 'Export backup'),
          h('button', { class: 'btn', onclick: () => importInput.click() }, 'Import backup')))),
    importInput);

  el.append(h('h1', {}, 'Vault'), header, banner, controls, list, settingsPanel);

  function renderHeader() {
    const t = portfolioTotals(items, prices);
    const copies = (list) => list.reduce((n, it) => n + it.qty, 0);
    const pending = copies(items.filter((it) => !prices.has(itemKey(it))));
    const unloaded = copies(items.filter((it) => failed.has(it.cardId) && prices.get(itemKey(it)) == null));
    const unpriced = t.unpriced - pending - unloaded;
    // The oldest TCGplayer update among your cards: the honest "as of" for the total.
    const times = [...updatedAt.values()].map((s) => new Date(s).getTime()).filter((n) => !Number.isNaN(n));
    const asOf = times.length ? new Date(Math.min(...times)) : null;
    header.replaceChildren(...[
      h('div', { class: 'total num' }, usd(t.total)),
      h('div', { class: 'muted small' },
        `${t.cards} card${t.cards === 1 ? '' : 's'}`,
        asOf ? ` · TCGplayer prices updated ${asOf.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '',
        pending ? ` · updating ${pending}…` : ''),
      unpriced > 0 ? h('div', { class: 'small', style: { color: 'var(--accent)' } }, `${unpriced} card${unpriced === 1 ? '' : 's'} with no price, not in the total`) : null,
      unloaded > 0 ? h('div', { class: 'small muted' }, `${unloaded} card${unloaded === 1 ? '' : 's'} couldn't load (offline?), not in the total`) : null,
      staleCount ? h('div', { class: 'small muted' }, `Offline: ${staleCount} price${staleCount === 1 ? '' : 's'} from an earlier day`) : null,
    ].filter(Boolean));
  }

  // Banners are warnings, not residents: compact, and dismissible with a snooze
  // (install a month, backup a week — the reminder cadence). Snoozes live in
  // localStorage, not the backup: they're about this browser, not the Vault.
  const snoozes = () => {
    try { return JSON.parse(localStorage.getItem('cv-banner-snooze') || '{}'); } catch { return {}; }
  };
  const snoozed = (k) => (snoozes()[k] || 0) > Date.now();
  const snooze = (k, days) => {
    try {
      localStorage.setItem('cv-banner-snooze', JSON.stringify({ ...snoozes(), [k]: Date.now() + days * 86400000 }));
    } catch { /* private mode: the banner just comes back next visit */ }
    renderBanner();
  };
  const dismissBtn = (k, days, label) =>
    h('button', { type: 'button', class: 'banner-x', 'aria-label': label, onclick: () => snooze(k, days) }, '×');

  let bannerGen = 0;
  async function renderBanner() {
    // refreshAll() can fire again while the reminder check is in flight; only the
    // newest call may paint, or each pending call appends its own backup banner.
    const gen = ++bannerGen;
    const remind = await needsBackupReminder();
    if (gen !== bannerGen || !alive) return;
    const banners = [];
    if (isIOS() && !isStandalone() && !snoozed('install')) {
      banners.push(h('div', { class: 'banner', style: { marginTop: '12px' } },
        h('div', { class: 'b-text' },
          h('strong', {}, 'Add to Home Screen '),
          'so Safari can’t erase your Vault. ',
          h('details', { class: 'banner-how' },
            h('summary', {}, 'How'),
            h('p', {}, 'Tap Share, then Add to Home Screen. Home Screen apps keep their data.',
              items.length ? ' Cards saved here won\u2019t move over by themselves: export a backup first, then import it in the Home Screen app.' : ''))),
        dismissBtn('install', 30, 'Dismiss install reminder for a month')));
    }
    if (remind && !snoozed('backup')) {
      banners.push(h('div', { class: 'banner', style: { marginTop: '12px' } },
        h('span', { class: 'b-text' }, 'No recent backup — your Vault could be erased.'),
        h('button', { class: 'btn', style: { minHeight: '44px', flex: '0 0 auto' }, onclick: onExport }, 'Back up'),
        dismissBtn('backup', 7, 'Dismiss backup reminder for a week')));
    }
    banner.replaceChildren(...banners);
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
    const mine = typeof p === 'number' && rawPriced.get(key) === false;
    // The link and the controls are siblings, so a slightly-off tap on +/− never opens the card.
    return h('div', { class: 'item' },
      h('a', { class: 'i-link', href: isSealedItem(it) ? `#/sealed/${it.productId}` : `#/card/${encodeURIComponent(it.cardId)}?variant=${encodeURIComponent(it.variant)}` },
        it.thumb ? h('img', { src: it.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
        h('div', { style: { minWidth: 0 } },
          h('div', { class: 'i-name' }, h('span', { class: 'i-title' }, it.name), it.grade ? h('span', { class: 'badge grade' }, gradeLabel(it)) : null, it.centering ? h('span', { class: 'badge', title: 'Best grade the centering allows' }, `PSA ≤${it.centering.ceiling}`) : null),
          h('div', { class: 'i-meta' }, (isSealedItem(it) ? [it.setName, 'Sealed'] : [it.setName, `#${it.number}`, variantLabel(it.variant)]).filter(Boolean).join(' · ')),
          it.notes ? h('div', { class: 'i-meta', style: { fontStyle: 'italic' } }, it.notes) : null,
          // Price under the name, not beside it: a value column squeezes names to "C…".
          h('div', { class: 'i-val num' },
            !known ? h('span', { class: 'muted' }, '…') : typeof p === 'number' ? usd(p * it.qty) : h('span', { class: 'muted small' }, failed.has(it.cardId) ? 'Offline' : 'No price'),
            it.grade && gradedInfo.get(key)?.source === 'PokeInvest'
              ? h('span', { class: 'muted small' }, ` · ${['PokeInvest', asOf(gradedInfo.get(key).asOf)].filter(Boolean).join(' · ')}`)
              : mine ? h('span', { class: 'muted small' }, ' · your value') : null,
            typeof p === 'number' && it.qty > 1 ? h('span', { class: 'muted small' }, ` · ${usd(p)} ea`) : null))),
      h('div', { class: 'i-side' },
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': `One less ${it.name}`, onclick: () => changeQty(it, -1) }, '−'),
          h('span', { class: 'num', 'aria-label': 'Quantity' }, it.qty),
          h('button', { type: 'button', 'aria-label': `One more ${it.name}`, onclick: () => changeQty(it, 1) }, '+')),
        h('button', { type: 'button', class: 'btn ghost', style: { minHeight: '44px', padding: '0 10px' }, 'aria-label': `Edit ${it.name}`, onclick: () => openEditor(it) }, 'Edit')));
  }

  let editor = null;
  function closeEditor() {
    editor?.remove();
    editor = null;
  }

  function openEditor(it) {
    closeEditor();
    const key = itemKey(it);
    const card = cardsById.get(it.cardId);
    const versions = [...new Set([it.variant, ...(card ? priceVariants(card) : [])])];
    const notes = h('textarea', { class: 'input', rows: 2, placeholder: 'e.g. binder 2, slabbed PSA 9', 'aria-label': 'Notes' });
    notes.value = it.notes || '';
    const version = h('select', { class: 'input', 'aria-label': 'Version' },
      versions.map((v) => h('option', { value: v, selected: v === it.variant }, variantLabel(v))));
    const raw = isSealedItem(it) ? sealedPrice(it) : card ? priceFor(card, it.variant) : null;
    const value = h('input', { class: 'input num', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: 'per copy', value: it.myValue ?? '', 'aria-label': 'Your value per copy' });

    const save = async () => {
      const n = parseFloat(value.value);
      await updateItem(key, { notes: notes.value.trim() || undefined, myValue: Number.isFinite(n) && n >= 0 ? n : null });
      if (version.value !== it.variant) await changeVariant(key, version.value);
      closeEditor();
      items = await listItems();
      prices.clear();
      rawPriced.clear();
      for (const c of cardsById.values()) applyCard(c, false);
      applySealed();
      for (const x of items) if (!prices.has(itemKey(x)) && !cardsById.has(x.cardId)) prices.set(itemKey(x), ownValue(x));
      refreshAll();
      toast('Saved');
    };
    const remove = async () => {
      if (!confirm(`Remove all ${it.qty} of ${it.name} (${variantLabel(it.variant)}) from your Vault?`)) return;
      await removeItem(key);
      closeEditor();
      items = await listItems();
      refreshAll();
      toast('Removed');
    };

    editor = h('div', { class: 'sheet stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Edit ${it.name}` },
      h('h2', { style: { margin: 0 } }, it.name),
      h('div', { class: 'muted small' }, (isSealedItem(it) ? [it.setName, 'Sealed'] : [it.setName, `#${it.number}`]).filter(Boolean).join(' · ')),
      isSealedItem(it) ? null : h('label', { class: 'field' }, h('span', {}, 'Version'), version),
      h('label', { class: 'field' }, h('span', {}, 'Notes'), notes),
      h('label', { class: 'field' },
        h('span', {}, 'Your value per copy (optional)'), value,
        h('span', { class: 'muted small' }, it.grade
          ? 'Your value for this slab wins over PokeInvest\u2019s graded price.'
          : raw
          ? `Used only if TCGplayer has no raw price. Raw price now: ${usd(raw.usd)}.`
          : 'TCGplayer has no raw price for this version, so this goes in your total.')),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: save }, 'Save'),
        h('button', { class: 'btn', onclick: closeEditor }, 'Cancel')),
      h('button', { class: 'btn ghost block', style: { color: 'var(--danger, #e5484d)' }, onclick: remove }, 'Remove from Vault'));
    document.body.append(editor);
    (isSealedItem(it) ? notes : version).focus();
  }

  async function changeQty(it, d) {
    const key = itemKey(it);
    const current = items.find((x) => itemKey(x) === key)?.qty ?? it.qty;
    if (d < 0 && current <= 1) {
      if (!confirm(`Remove ${it.name} (${variantLabel(it.variant)}) from your Vault?`)) return;
      await removeItem(key);
    } else {
      // Atomic, so two quick taps both count.
      await adjustQty(key, d);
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
    const tcgUpdated = card.pricing?.tcgplayer?.updated;
    if (tcgUpdated) updatedAt.set(card.id, tcgUpdated);
    failed.delete(card.id);
    cardsById.set(card.id, card);
    if (stale) staleCount++;
    for (const it of items.filter((x) => x.cardId === card.id)) {
      // Raw TCGplayer price first; your own value only fills a gap. A slab is never worth the raw
      // price: graded copies use your value, else PokeInvest's for that grade, else no price.
      if (it.grade) {
        applyGraded(it);
        continue;
      }
      const p = priceFor(card, it.variant);
      prices.set(itemKey(it), p ? p.usd : ownValue(it));
      rawPriced.set(itemKey(it), !!p);
    }
  }

  // Sealed entries are priced from the daily sealed catalog, not TCGdex.
  let sealedCatalog;
  const sealedPrice = (it) => {
    const s = sealedById(sealedCatalog, it.productId);
    return typeof s?.cents === 'number' ? { usd: s.cents / 100, source: 'TCGplayer', kind: 'market', updated: catalogTime(sealedCatalog) } : null;
  };
  function applySealed() {
    if (sealedCatalog === undefined) return;
    for (const it of items.filter(isSealedItem)) {
      const p = sealedPrice(it);
      prices.set(itemKey(it), p ? p.usd : ownValue(it));
      rawPriced.set(itemKey(it), !!p);
      if (p) updatedAt.set(it.cardId, p.updated);
    }
  }

  function applyGraded(it) {
    const g = gradedEntryPrice(it, piResults.get(itemKey(it)) ?? null);
    gradedInfo.set(itemKey(it), g);
    prices.set(itemKey(it), g.usd);
    rawPriced.set(itemKey(it), false);
  }

  async function loadGraded() {
    const graded = items.filter((it) => it.grade);
    if (!graded.length || !settings.piKey) return;
    try {
      const got = await refreshGraded(graded, { cardFor: (id) => cardsById.get(id), piMatch: settings.piMatch });
      for (const [k, r] of got) if (r.data) piResults.set(k, r);
    } catch {
      return; // PokeInvest unreachable: graded entries keep your values
    }
    if (!alive) return;
    for (const it of graded) applyGraded(it);
    renderHeader();
    renderList();
  }

  async function loadPrices() {
    if (items.some(isSealedItem)) {
      try {
        sealedCatalog = await loadSealed();
      } catch {
        sealedCatalog = null;
        for (const it of items.filter(isSealedItem)) failed.add(it.cardId);
      }
      applySealed();
    }
    const ids = [...new Set(items.filter((it) => !isSealedItem(it)).map((it) => it.cardId))];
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
          failed.add(id);
          for (const it of items.filter((x) => x.cardId === id)) prices.set(itemKey(it), ownValue(it));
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
      loadGraded();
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
    if (items.length && !confirm(`Replace your ${items.length} Vault entr${items.length === 1 ? 'y' : 'ies'} with this backup?`)) return;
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
    closeEditor();
  };
}
