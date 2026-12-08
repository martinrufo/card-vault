import { h, toast, usd } from '../ui/dom.js';
import { loadSealed, sealedById, catalogTime } from '../lib/pricedata.js';
import { addSealed, getItem, needsBackupReminder } from '../lib/store.js';
import { itemKey } from '../lib/totals.js';
import { priceSource } from '../ui/price.js';
import { icon } from '../ui/icons.js';
import { getPiPrices } from '../lib/pokeinvest.js';
import { crossCheck } from '../lib/crosscheck.js';
import { checkBadge } from '../ui/crosscheck.js';
import { chart } from '../ui/chart.js';
import { loadHistory, seriesFor } from '../lib/pricedata.js';

/** A sealed product page: price, add to Vault; the chart and cross-check fill in below. */
/** @param {{getPiPrices?: Function}} [deps] for tests */
export async function render(el, params, deps = {}) {
  const { getPiPrices: getPi = getPiPrices } = deps;
  const id = Number(params.id);
  el.append(back(), skeleton());
  let catalog;
  try {
    catalog = await loadSealed();
  } catch (e) {
    el.replaceChildren(back(), h('div', { class: 'panel stack' },
      h('p', { class: 'error' }, e.offline ? 'Offline. Sealed prices need the price file once.' : "Couldn't load sealed prices."),
      h('button', { class: 'btn', onclick: () => dispatchEvent(new HashChangeEvent('hashchange')) }, 'Retry')));
    return;
  }
  const item = sealedById(catalog, id);
  if (!item) {
    el.replaceChildren(back(), h('div', { class: 'panel' },
      h('p', {}, catalog ? 'This product isn’t in the sealed price list.' : "Sealed prices aren't available yet.")));
    return;
  }

  const p = typeof item.cents === 'number' ? { usd: item.cents / 100, source: 'TCGplayer', kind: 'market', updated: catalogTime(catalog) } : null;
  const ownedEl = h('div', { class: 'small muted' });
  const key = itemKey({ cardId: `tcgp-${id}`, variant: 'sealed' });
  const refreshOwned = async () => {
    const it = await getItem(key);
    ownedEl.textContent = it ? `In your Vault · qty ${it.qty}` : '';
  };

  const addBtn = h('button', {
    class: 'btn-round', type: 'button', 'aria-label': `Add ${item.name} to Vault`,
    onclick: async () => {
      const it = await addSealed(item);
      navigator.storage?.persist?.();
      toast((await needsBackupReminder()) ? `Added · qty ${it.qty} · back up in Vault` : `Added · qty ${it.qty}`);
      refreshOwned();
    },
  }, icon('plus', { size: 26 }));

  // Filled by the price check and the history chart.
  const checkSlot = h('div', { class: 'check-slot' });
  const chartSlot = h('div', { class: 'chart-slot' });

  el.replaceChildren(
    back(),
    h('div', { class: 'card-hero sealed-hero' },
      item.image ? h('img', { src: item.image.replace('_200w', '_400w'), alt: item.name }) : h('div', { class: 'ph' }),
      h('div', {},
        h('h1', {}, item.name),
        h('div', { class: 'muted small' }, item.set),
        h('div', { class: 'price-big num' }, p ? usd(p.usd) : 'No price'),
        h('div', { class: 'muted small' }, p ? priceSource(p) : 'No TCGplayer price for this product'),
        checkSlot,
        ownedEl,
        h('div', { style: { marginTop: '12px' } }, addBtn))),
    chartSlot
  );
  await refreshOwned();

  chartSlot.replaceChildren(h('div', { class: 'skeleton', style: { height: '150px' } }));
  loadHistory(id).then((hist) => {
    chartSlot.replaceChildren(...(hist ? [chart(seriesFor(hist, id, 'normal'), { today: new Date().toISOString().slice(0, 10) })] : []));
  });

  // Cross-check against PokeInvest's sold median where it lists the product (no Cardmarket figure for sealed).
  if (p) {
    getPi(id, { auto: false }).then((r) => {
      const u = r.data?.ungraded;
      if (!u || !el.isConnected) return;
      checkSlot.replaceChildren(...[checkBadge(crossCheck({
        tcgplayer: { usd: p.usd, updated: p.updated },
        pokeinvest: { usd: u.medianUsd, sales: u.sales, date: u.newestSale?.date ?? null },
        cardmarket: null,
      }))].filter(Boolean));
    }).catch(() => {});
  }
}

function skeleton() {
  return h('div', { class: 'card-hero' },
    h('div', { class: 'skeleton', style: { aspectRatio: '1', width: '100%' } }),
    h('div', { class: 'stack' },
      h('div', { class: 'skeleton', style: { height: '24px' } }),
      h('div', { class: 'skeleton', style: { height: '36px', width: '60%' } })));
}

function back() {
  return h('button', { class: 'btn ghost', style: { padding: '0 4px', minHeight: '40px' }, onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/search?kind=sealed')) }, '‹ Back');
}
