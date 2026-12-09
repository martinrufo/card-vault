import { h, usd } from './dom.js';
import { API as PI_SITE } from '../lib/pokeinvest.js';

const when = (d) => (d ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null);

/** "Sources disagree" pill, or a quiet "Check sources" link, for a crossCheck() result; null with one source. */
export function checkBadge(result) {
  if (!result || result.refs.length < 2) return null;
  return h('button', { type: 'button', class: result.disagree ? 'pill warn' : 'link-quiet', onclick: () => openSheet(result) },
    result.disagree ? 'Sources disagree' : 'Check sources');
}

function openSheet(result) {
  const today = new Date().toISOString().slice(0, 10);
  document.querySelector('.sheet.sources')?.remove();
  const sheet = h('div', { class: 'sheet sources stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Price sources' },
    h('h2', { style: { margin: 0 } }, 'Price sources'),
    h('p', { class: 'muted small', style: { margin: 0 } }, result.disagree
      ? 'These differ by more than 30% and $2. Your Vault total still uses TCGplayer.'
      : 'These agree within 30% or $2. Your Vault total uses TCGplayer.'),
    result.refs.map((r) => h('div', { class: 'kv' },
      h('div', {},
        h('div', {}, r.source),
        h('div', { class: 'muted small' }, [
          r.source === 'TCGplayer' ? 'market price' : null,
          typeof r.sales === 'number' ? `${r.sales} sale${r.sales === 1 ? '' : 's'}` : null,
          r.eur != null ? `€${r.eur.toFixed(2)} at ${r.rate}` : null,
          r.rateDate && r.rateDate !== today ? `rate ${when(r.rateDate)}` : null,
          when(r.date),
        ].filter(Boolean).join(' · '))),
      h('div', { class: 'num', style: { fontWeight: 700 } }, usd(r.usd)))),
    result.refs.some((r) => r.source.startsWith('PokeInvest'))
      ? h('a', { class: 'small muted tap-link', href: PI_SITE, target: '_blank', rel: 'noopener' }, 'Prices by PokeInvest ↗')
      : null,
    h('button', { class: 'btn', onclick: () => sheet.remove() }, 'Close'));
  document.body.append(sheet);
}
