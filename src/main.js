import './styles.css';
import { route } from './router.js';

const views = {
  scan: () => import('./views/scan.js'),
  search: () => import('./views/search.js'),
  card: () => import('./views/card.js'),
  center: () => import('./views/center.js'),
  portfolio: () => import('./views/portfolio.js'),
};

const root = document.getElementById('view');
let cleanup = null;
let renderId = 0;

async function render() {
  const id = ++renderId;
  const { view, params } = route(location.hash);
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  const tab = view === 'card' || view === 'center' ? null : view;
  document.querySelectorAll('#tabs a').forEach((a) => {
    a.toggleAttribute('aria-current', a.dataset.tab === tab);
  });

  let mod;
  try {
    mod = await views[view]();
  } catch {
    // A new version was deployed and this tab's old code chunks are gone: reload once to get the new app.
    if (!sessionStorage.getItem('cv-reloaded')) {
      sessionStorage.setItem('cv-reloaded', '1');
      location.reload();
      return;
    }
    root.textContent = "Couldn't load this screen. Check your connection and reload.";
    return;
  }
  sessionStorage.removeItem('cv-reloaded');
  if (id !== renderId) return; // a newer navigation won
  root.replaceChildren();
  root.dataset.view = view;
  window.scrollTo(0, 0);
  cleanup = (await mod.render(root, params)) || null;
}

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js');
}
