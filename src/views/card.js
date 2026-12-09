import { h, toast, usd } from '../ui/dom.js';
import { loadCard } from '../lib/cards.js';
import { priceFor, priceVariants, defaultVariant, variantLabel } from '../lib/pricing.js';
import { addItem, getItem, updateItem, getSettings, setSettings, needsBackupReminder } from '../lib/store.js';
import { getPiPrices, gradeOf, searchPi, API as PI_SITE } from '../lib/pokeinvest.js';
import { piRefFor, chipValue, productIdFor } from '../lib/graded.js';
import { crossCheck, cardmarketFor, getEurUsd } from '../lib/crosscheck.js';
import { checkBadge } from '../ui/crosscheck.js';
import { chart } from '../ui/chart.js';
import { loadHistory, seriesFor } from '../lib/pricedata.js';
import { itemKey } from '../lib/totals.js';
import { applyWear } from '../lib/centering.js';
import { gradingVerdict } from '../lib/verdict.js';
import { getChecking, clearChecking } from '../lib/checking.js';
import { priceSource } from '../ui/price.js';

const shortDate = (d) => (d ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null);

const PI_LINES = {
  nokey: 'Add a free PokeInvest key in Vault settings for graded prices.',
  badkey: 'PokeInvest key not accepted.',
  limit: 'PokeInvest monthly limit reached.',
};

/** @param {{loadCard?: Function, getPiPrices?: Function, searchPi?: Function}} [deps] for tests */
export async function render(el, params, deps = {}) {
  const { loadCard: load = loadCard, getPiPrices: getPi = getPiPrices, searchPi: findPi = searchPi, getEurUsd: eurUsd = getEurUsd, loadHistory: loadHist = loadHistory } = deps;
  el.append(h('p', { class: 'muted' }, 'Loading card…'));
  let card, stale;
  try {
    ({ card, stale } = await load(params.id));
  } catch (e) {
    el.replaceChildren(
      back(),
      h('div', { class: 'panel stack' },
        h('p', { class: 'error' }, e.offline ? "Couldn't reach the card database." : "Couldn't load this card."),
        h('button', { class: 'btn', onclick: () => dispatchEvent(new HashChangeEvent('hashchange')) }, 'Retry'))
    );
    return;
  }

  const variants = priceVariants(card);
  let variant = params.variant && (variants.includes(params.variant) || !variants.length) ? params.variant : defaultVariant(card);
  let settings = await getSettings();
  let pi = { status: 'loading' }; // PokeInvest answer for the current version
  let piSeq = 0;
  let rate = null; // EUR→USD for the Cardmarket figure
  let rateDate = null; // the day that rate was fetched
  const local = { wear: 'clean', psa10Price: null, psa9Price: null }; // used until the card is in the portfolio

  const priceEl = h('div', { class: 'price-big num' });
  const sourceEl = h('div', { class: 'muted small' });
  const checkEl = h('div', { class: 'check-slot' });
  const ownedEl = h('div', { class: 'small muted' });
  const gradePanel = h('div', { class: 'panel stack' });
  const chipsEl = h('div', { class: 'chips' });
  const piEl = h('div', { class: 'stack pi-info' });
  const chartSlot = h('div', { class: 'chart-slot' });
  let chartSeq = 0;
  async function loadChart() {
    const id = ++chartSeq;
    const pid = productIdFor(card, variant);
    chartSlot.replaceChildren(h('div', { class: 'skeleton', style: { height: '150px' } }));
    const hist = pid == null ? null : await loadHist(pid);
    if (id !== chartSeq) return;
    // No history file at all (site not built yet, offline): leave the space empty rather than say "no history".
    chartSlot.replaceChildren(...(pid != null && !hist ? [] : [chart(seriesFor(hist, pid, variant), { today: new Date().toISOString().slice(0, 10) })]));
  }

  const seg = variants.length > 1
    ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Version' },
        variants.map((v) => h('button', { type: 'button', 'data-v': v, onclick: () => setVariant(v) }, variantLabel(v))))
    : null;

  async function setVariant(v) {
    variant = v;
    history.replaceState(null, '', `#/card/${encodeURIComponent(card.id)}?variant=${encodeURIComponent(v)}`);
    // Forget the previous version's PokeInvest answer (and drop its pending reply) before repainting.
    pi = { status: 'loading' };
    piSeq++;
    await refresh();
    loadPi();
    loadChart();
  }

  async function loadPi() {
    const id = ++piSeq;
    const ref = piRefFor(card, variant, settings.piMatch);
    let next;
    try {
      next = ref == null ? { status: 'noref' } : await getPi(ref, { auto: false });
    } catch {
      next = { status: 'offline' };
    }
    if (id !== piSeq) return;
    pi = next;
    await refresh();
  }

  function openFinder() {
    const list = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Searching PokeInvest…'));
    const sheet = h('div', { class: 'sheet stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Find on PokeInvest' },
      h('h2', { style: { margin: 0 } }, 'Which one is it?'),
      h('div', { class: 'muted small' }, `${card.name} · ${[card.set?.name, `#${card.number}`].filter(Boolean).join(' · ')}`),
      list,
      h('button', { class: 'btn', onclick: () => sheet.remove() }, 'Cancel'));
    document.body.append(sheet);
    findPi(`${card.name} ${card.number}`).then((found) => {
      const cards = found.filter((f) => f.type !== 'sealed');
      list.replaceChildren(...(cards.length
        ? cards.map((f) => h('button', { class: 'btn block', style: { justifyContent: 'flex-start', textAlign: 'left' }, onclick: async () => {
            settings = await setSettings({ piMatch: { ...settings.piMatch, [card.id]: f.id } });
            sheet.remove();
            loadPi();
          } }, [f.name, f.set].filter(Boolean).join(' · ')))
        : [h('p', { class: 'muted small' }, 'Nothing found on PokeInvest.')]));
    }).catch(() => list.replaceChildren(h('p', { class: 'error small' }, "Couldn't reach PokeInvest.")));
  }

  function gradeChip(label, value, inputLabel) {
    const sub = value.source === 'yours' ? 'Your entry'
      : value.source === 'PokeInvest' ? ['PokeInvest', `${value.sales} sale${value.sales === 1 ? '' : 's'}`, shortDate(value.date)].filter(Boolean).join(' · ')
      : null;
    return h('div', { class: 'chip' },
      h('div', { class: 'k' }, label),
      value.usd != null
        ? [h('div', { class: 'v num' }, usd(value.usd)), h('div', { class: 's' }, sub)]
        : h('button', { type: 'button', class: 'chip-add', onclick: () => gradePanel.querySelector(`input[aria-label="${inputLabel}"]`)?.focus() }, 'Add price'));
  }

  function renderPi() {
    const data = pi.data;
    const others = (data?.graded || [])
      .filter((g) => !(String(g.grader).toUpperCase() === 'PSA' && (g.grade === 9 || g.grade === 10)))
      .sort((a, b) => a.grader.localeCompare(b.grader) || Number(b.grade) - Number(a.grade));
    const line = pi.status === 'offline'
      ? (data ? `Offline · graded prices from ${shortDate(pi.fetchedAt)}` : "Couldn't reach PokeInvest.")
      : PI_LINES[pi.status] ?? null;
    const find = pi.status === 'noref' || pi.status === 'none'
      ? h('p', { class: 'muted small', style: { margin: 0 } },
          pi.status === 'none' ? "PokeInvest doesn't list this version by its TCGplayer id. " : '',
          h('button', { type: 'button', class: 'link-accent', onclick: openFinder }, 'Find on PokeInvest'))
      : null;
    piEl.replaceChildren(...[
      line ? h('p', { class: 'muted small', style: { margin: 0 } }, line) : null,
      find,
      others.length
        ? h('div', { class: 'grades' },
            h('div', { class: 'muted small' }, 'Other grades'),
            others.map((g) => h('div', { class: 'kv small' },
              h('span', {}, `${g.grader} ${g.grade}`),
              h('span', { class: 'num' }, `${usd(g.medianUsd)} · ${g.sales} sale${g.sales === 1 ? '' : 's'}${g.newestDate ? ` · ${shortDate(g.newestDate)}` : ''}`))))
        : null,
      data ? h('a', { class: 'small muted tap-link', href: PI_SITE, target: '_blank', rel: 'noopener' }, 'Prices by PokeInvest ↗') : null,
    ].filter(Boolean));
  }

  async function refresh() {
    const p = priceFor(card, variant);
    priceEl.textContent = p ? usd(p.usd) : 'No price';
    sourceEl.textContent = (variants.length === 1 ? variantLabel(variant) + ' · ' : '') + priceSource(p) + (stale ? ' · offline, last known' : '');
    seg?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === variant)));
    const cm = cardmarketFor(card, variant);
    const u = pi.data?.ungraded;
    checkEl.replaceChildren(...[checkBadge(crossCheck({
      tcgplayer: p ? { usd: p.usd, updated: p.updated } : null,
      pokeinvest: u ? { usd: u.medianUsd, sales: u.sales, date: u.newestSale?.date ?? null } : null,
      cardmarket: cm && rate ? { usd: Math.round(cm.eur * rate * 100) / 100, eur: cm.eur, rate, rateDate, updated: cm.updated } : null,
    }))].filter(Boolean));
    const item = await getItem(itemKey({ cardId: card.id, variant }));
    ownedEl.textContent = item ? `In your Vault · qty ${item.qty}` : '';
    renderGrade(item, p);
  }

  /** The PSA 9 / PSA 10 figures in use: the owner's entry, else PokeInvest. */
  const graded = (item) => ({
    psa10: chipValue({ own: item ? item.psa10Price ?? null : local.psa10Price, pi: gradeOf(pi.data, 'PSA', 10) }),
    psa9: chipValue({ own: item ? item.psa9Price ?? null : local.psa9Price, pi: gradeOf(pi.data, 'PSA', 9) }),
  });

  function renderGrade(item, p) {
    const wear = item?.wear ?? local.wear;
    const psa10Price = item ? item.psa10Price ?? null : local.psa10Price;
    const psa9Price = item ? item.psa9Price ?? null : local.psa9Price;
    // Your own value stands in when TCGplayer has no price.
    const raw = p ? p.usd : typeof item?.myValue === 'number' ? item.myValue : null;
    // A just-checking measurement (card not saved) stands in until a saved one exists.
    const check = item?.centering ? null : getChecking(card.id, variant);
    const centering = item?.centering ?? check;
    const measured = centering?.ceiling ?? null;
    const ceiling = measured == null ? null : applyWear(measured, wear);
    const g = graded(item);
    const v = gradingVerdict({ raw, ceiling, psa10Price: g.psa10.usd, psa9Price: g.psa9.usd, fee: settings.fee });
    chipsEl.replaceChildren(
      h('div', { class: 'chip' }, h('div', { class: 'k' }, 'Raw'), h('div', { class: 'v num' }, p ? usd(p.usd) : '—'), h('div', { class: 's' }, p ? 'TCGplayer' : 'No price')),
      gradeChip('PSA 9', g.psa9, 'PSA 9 sold price'),
      gradeChip('PSA 10', g.psa10, 'PSA 10 sold price'));
    renderPi();

    const save = async (patch) => {
      if (item) await updateItem(itemKey(item), patch);
      else Object.assign(local, patch);
      await refresh();
    };

    const wearSel = h('div', { class: 'seg', role: 'group', 'aria-label': 'Condition' },
      [['clean', 'Clean'], ['minor', 'Minor wear'], ['visible', 'Visible wear']].map(([k, label]) =>
        h('button', { type: 'button', 'aria-pressed': String(wear === k), onclick: () => save({ wear: k }) }, label)));

    const gradedInput = (field, value, label, placeholder) => {
      const input = h('input', {
        class: 'input num', type: 'number', inputmode: 'decimal', min: '0', step: '0.01',
        placeholder, value: value ?? '', 'aria-label': label,
      });
      input.addEventListener('change', () => {
        const n = parseFloat(input.value);
        save({ [field]: Number.isFinite(n) && n >= 0 ? n : null });
      });
      return input;
    };
    const priceInput = gradedInput('psa10Price', psa10Price, 'PSA 10 sold price', 'e.g. 120');
    const price9Input = gradedInput('psa9Price', psa9Price, 'PSA 9 sold price', 'e.g. 45');

    const printed = `${card.number}${card.set?.official ? '/' + card.set.official : ''}`;
    const q = encodeURIComponent(`${card.name} ${printed}${card.set?.name ? ' ' + card.set.name : ''}`);
    const qPsa = encodeURIComponent(`${card.name} ${printed} PSA`);

    gradePanel.replaceChildren(
      h('h2', {}, 'Worth grading?'),
      h('div', { class: 'kv', style: { gap: '12px', alignItems: 'baseline' } }, h('span', { class: 'muted' }, 'Centering'),
        measured
          ? h('div', { style: { textAlign: 'right' } },
              h('div', { style: { fontWeight: 700 } }, `max PSA ${measured}${check ? ' · Not saved' : ''}`),
              h('div', { class: 'muted small' }, `${centering.front.lr.join('/')} · ${centering.front.tb.join('/')} · `,
                h('a', { class: 'tap-link inline', href: centerHref(), style: { color: 'var(--accent)' } }, 'Re-measure')))
          : h('a', { class: 'tap-link', href: centerHref(), style: { color: 'var(--accent)', fontWeight: 700 } }, 'Measure centering')),
      h('label', { class: 'field' }, h('span', {}, 'Condition (corners, edges, surface)'), wearSel),
      h('div', { class: 'row', style: { alignItems: 'flex-start' } },
        h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, 'PSA 10 sold price'), priceInput),
        h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, 'PSA 9 sold price'), price9Input)),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Optional: what you found on eBay or PriceCharting. Your entry wins over PokeInvest.'),
      h('div', { class: 'links' },
        h('a', { href: `https://www.pricecharting.com/search-products?q=${q}&type=prices`, target: '_blank', rel: 'noopener' }, 'PriceCharting ↗'),
        h('a', { href: `https://www.ebay.com/sch/i.html?_nkw=${qPsa}&LH_Sold=1&LH_Complete=1`, target: '_blank', rel: 'noopener' }, 'eBay sold PSA ↗')),
      h('div', {},
        h('div', { class: `verdict ${v.worth === true ? 'good' : v.worth === false ? 'bad' : ''}` },
          measured ? '' : 'Before measuring: ', v.text),
        h('div', { class: 'muted small' }, `Rule of thumb, not a guarantee. Grading fee $${settings.fee}, change it in Vault settings.`))
    );
  }

  const centerHref = () => `#/center/${encodeURIComponent(card.id)}?variant=${encodeURIComponent(variant)}`;

  el.replaceChildren(
    back(),
    h('div', { class: 'card-hero' },
      card.image ? h('img', { src: card.image, alt: card.name }) : h('div', { class: 'ph', style: { aspectRatio: '63/88', background: 'var(--surface-2)', borderRadius: '10px' } }),
      h('div', {},
        h('h1', {}, card.name),
        h('div', { class: 'muted small' }, [card.set?.name, `#${card.number}${card.set?.official ? '/' + card.set.official : ''}`, card.rarity].filter(Boolean).join(' · ')),
        priceEl, sourceEl, checkEl, ownedEl)),
    chipsEl,
    gradePanel,
    piEl,
    chartSlot,
    h('div', { class: 'stack', style: { marginTop: '16px' } },
      seg,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: async () => {
          const it = await addItem(card, variant);
          if (it.qty === 1 && !it.wear && (local.wear !== 'clean' || local.psa10Price != null || local.psa9Price != null)) {
            await updateItem(itemKey(it), { wear: local.wear, psa10Price: local.psa10Price, psa9Price: local.psa9Price });
          }
          // A centering check made before adding comes along onto the new entry.
          const check = getChecking(card.id, variant);
          if (check && !it.centering) {
            await updateItem(itemKey(it), { centering: check });
            clearChecking(card.id, variant);
          }
          navigator.storage?.persist?.();
          toast((await needsBackupReminder()) ? `Added · qty ${it.qty} · back up in Vault` : `Added · qty ${it.qty}`);
          refresh();
        } }, 'Add to Vault')))
  );
  await refresh();
  loadPi();
  loadChart();
  eurUsd().then((r) => {
    rate = r?.rate ?? null;
    rateDate = r?.date ?? null;
    if (rate) refresh();
  });
}

function back() {
  return h('button', { class: 'btn ghost', style: { padding: '0 4px', minHeight: '44px' }, onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/scan')) }, '‹ Back');
}
