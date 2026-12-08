import './styles.css';
import { route } from './router.js';
import { icon } from './ui/icons.js';

// Icons above each tab label.
document.querySelectorAll('#tabs a').forEach((a) => a.prepend(icon(a.dataset.tab, { size: 24 })));

const views = {
  scan: () => import('./views/scan.js'),
  search: () => import('./views/search.js'),
  card: () => import('./views/card.js'),
  center: () => import('./views/center.js'),
  vault: () => import('./views/portfolio.js'),
  sealed: () => import('./views/sealed.js'),
};
if (import.meta.env.DEV) views.dev = () => import('./views/accuracy.js');

const root = document.getElementById('view');
let cleanup = null;
let renderId = 0;
let currentHash = location.hash;

async function render() {
  const id = ++renderId;
  const { view, params } = route(location.hash);
  // Remember where we came from, so a screen can step back instead of piling up history.
  window.__prevHash = currentHash === location.hash ? window.__prevHash : currentHash;
  currentHash = location.hash;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  const tab = view === 'card' || view === 'center' || view === 'sealed' || view === 'dev' ? null : view;
  document.querySelectorAll('#tabs a').forEach((a) => {
    // aria-current="page" is what VoiceOver announces as the current tab.
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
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
