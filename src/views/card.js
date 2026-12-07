import { h, toast, usd } from '../ui/dom.js';
import { loadCard } from '../lib/cards.js';
import { priceFor, priceVariants, defaultVariant, variantLabel } from '../lib/pricing.js';
import { addItem, getItem, updateItem, getSettings, needsBackupReminder } from '../lib/store.js';
import { itemKey } from '../lib/totals.js';
import { applyWear } from '../lib/centering.js';
import { gradingVerdict } from '../lib/verdict.js';
import { priceSource } from '../ui/price.js';

export async function render(el, params) {
  el.append(h('p', { class: 'muted' }, 'Loading card…'));
  let card, stale;
  try {
    ({ card, stale } = await loadCard(params.id));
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
  const settings = await getSettings();
  const local = { wear: 'clean', psa10Price: null, psa9Price: null }; // used until the card is in the portfolio

  const priceEl = h('div', { class: 'price-big num' });
  const sourceEl = h('div', { class: 'muted small' });
  const ownedEl = h('div', { class: 'small muted' });
  const gradePanel = h('div', { class: 'panel stack' });

  const seg = variants.length > 1
    ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Version' },
        variants.map((v) => h('button', { type: 'button', 'data-v': v, onclick: () => setVariant(v) }, variantLabel(v))))
    : null;

  async function setVariant(v) {
    variant = v;
    history.replaceState(null, '', `#/card/${encodeURIComponent(card.id)}?variant=${encodeURIComponent(v)}`);
    await refresh();
  }

  async function refresh() {
    const p = priceFor(card, variant);
    priceEl.textContent = p ? usd(p.usd) : 'No price';
    sourceEl.textContent = (variants.length === 1 ? variantLabel(variant) + ' · ' : '') + priceSource(p) + (stale ? ' · offline, last known' : '');
    seg?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === variant)));
    const item = await getItem(itemKey({ cardId: card.id, variant }));
    ownedEl.textContent = item ? `In your portfolio · qty ${item.qty}` : '';
    renderGrade(item, p);
  }

  function renderGrade(item, p) {
    const wear = item?.wear ?? local.wear;
    const psa10Price = item ? item.psa10Price ?? null : local.psa10Price;
    const psa9Price = item ? item.psa9Price ?? null : local.psa9Price;
    // Your own value stands in when TCGplayer has no price.
    const raw = p ? p.usd : typeof item?.myValue === 'number' ? item.myValue : null;
    const measured = item?.centering?.ceiling ?? null;
    const ceiling = applyWear(measured ?? 10, wear);
    const v = gradingVerdict({ raw, ceiling, psa10Price, psa9Price, fee: settings.fee });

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
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'Centering'),
        measured
          ? h('span', {}, `${item.centering.front.lr.join('/')} · ${item.centering.front.tb.join('/')} → max PSA ${measured}`)
          : h('a', { href: `#/center/${encodeURIComponent(card.id)}?variant=${encodeURIComponent(variant)}`, style: { color: 'var(--accent)' } }, 'Measure')),
      h('label', { class: 'field' }, h('span', {}, 'Condition (corners, edges, surface)'), wearSel),
      h('div', { class: 'row', style: { alignItems: 'flex-start' } },
        h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, 'PSA 10 sold price'), priceInput),
        h('label', { class: 'field', style: { flex: 1 } }, h('span', {}, 'PSA 9 sold price'), price9Input)),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Optional: what you found on eBay or PriceCharting.'),
      h('div', { class: 'links' },
        h('a', { href: `https://www.pricecharting.com/search-products?q=${q}&type=prices`, target: '_blank', rel: 'noopener' }, 'PriceCharting ↗'),
        h('a', { href: `https://www.ebay.com/sch/i.html?_nkw=${qPsa}&LH_Sold=1&LH_Complete=1`, target: '_blank', rel: 'noopener' }, 'eBay sold PSA ↗')),
      h('div', {},
        h('div', { class: `verdict ${v.worth === true ? 'good' : v.worth === false ? 'bad' : ''}` },
          measured ? '' : 'Before measuring: ', v.text),
        h('div', { class: 'muted small' }, `Rule of thumb, not a guarantee. Grading fee $${settings.fee}, change it in Portfolio.`))
    );
  }

  el.replaceChildren(
    back(),
    h('div', { class: 'card-hero' },
      card.image ? h('img', { src: card.image, alt: card.name }) : h('div', { class: 'ph', style: { aspectRatio: '63/88', background: 'var(--surface-2)', borderRadius: '10px' } }),
      h('div', {},
        h('h1', {}, card.name),
        h('div', { class: 'muted small' }, [card.set?.name, `#${card.number}${card.set?.official ? '/' + card.set.official : ''}`, card.rarity].filter(Boolean).join(' · ')),
        priceEl, sourceEl, ownedEl)),
    h('div', { class: 'stack', style: { marginTop: '16px' } },
      seg,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: async () => {
          const it = await addItem(card, variant);
          if (it.qty === 1 && !it.wear && (local.wear !== 'clean' || local.psa10Price != null || local.psa9Price != null)) {
            await updateItem(itemKey(it), { wear: local.wear, psa10Price: local.psa10Price, psa9Price: local.psa9Price });
          }
          navigator.storage?.persist?.();
          toast((await needsBackupReminder()) ? `Added · qty ${it.qty} · back up in Portfolio` : `Added · qty ${it.qty}`);
          refresh();
        } }, 'Add to portfolio'),
        h('a', { class: 'btn', href: `#/center/${encodeURIComponent(card.id)}?variant=${encodeURIComponent(variant)}` }, 'Check centering')),
      gradePanel)
  );
  await refresh();
}

function back() {
  return h('button', { class: 'btn ghost', style: { padding: '0 4px', minHeight: '40px' }, onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/scan')) }, '‹ Back');
}
