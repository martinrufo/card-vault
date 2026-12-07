import { usd } from './dom.js';

/** "$0.42 · TCGplayer · Dec 7" or "No price". */
export function priceLabel(p) {
  if (!p) return 'No price';
  const date = p.updated ? new Date(p.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
  return [usd(p.usd), p.source, date].filter(Boolean).join(' · ');
}

export function priceSource(p) {
  if (!p) return 'No TCGplayer price for this version';
  const date = p.updated ? new Date(p.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
  return `Raw · TCGplayer ${p.kind === 'mid' ? 'mid (no recent sales)' : 'market'}${date ? ` · ${date}` : ''}`;
}
