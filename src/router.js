const VIEWS = {
  scan: [],
  search: [],
  card: ['id'],
  center: ['id'],
  vault: [],
  sealed: ['id'],
};
// Development tools (e.g. #/dev/accuracy); never routed in the production build.
if (import.meta.env.DEV) VIEWS.dev = ['page'];

/**
 * Parse a location hash into a view name and params.
 * @param {string} hash e.g. "#/card/swsh3-136?variant=normal"
 * @returns {{view: string, params: Record<string,string>}}
 */
export function route(hash) {
  const raw = (hash || '').replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  let parts;
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { view: 'scan', params: {} };
  }
  // "Portfolio" was renamed "Vault"; old links and bookmarks keep working.
  const view = parts[0] === 'portfolio' ? 'vault' : parts[0];
  if (!view || !(view in VIEWS)) return { view: 'scan', params: {} };

  const params = {};
  VIEWS[view].forEach((name, i) => {
    if (parts[i + 1] !== undefined) params[name] = parts[i + 1];
  });
  for (const [k, v] of new URLSearchParams(query)) params[k] = v;
  if (VIEWS[view].some((name) => !(name in params))) return { view: 'scan', params: {} };
  return { view, params };
}

export function go(hash) {
  location.hash = hash;
}
