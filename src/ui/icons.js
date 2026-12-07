// Small inline icon set (24×24, stroked with currentColor) for the direction A design.
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="8.5" y="7.5" width="7" height="9" rx="1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>',
  vault: '<rect x="3.5" y="3.5" width="6" height="17" rx="1.5"/><rect x="12.5" y="3.5" width="8" height="17" rx="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-1" transform="translate(0 -6)"/>',
  bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z"/>',
  slab: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 8h14"/><rect x="8" y="10.5" width="8" height="8" rx="1"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
};

/**
 * @param {keyof PATHS} name
 * @param {{size?: number}} [opts]
 * @returns {SVGSVGElement}
 */
export function icon(name, { size = 24 } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  // Static, trusted markup defined above (no user data).
  svg.innerHTML = PATHS[name] || '';
  return svg;
}
