/** Running as an installed Home Screen app (not a Safari tab). */
export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}

/** iPhone/iPad, including iPadOS that reports itself as a Mac. */
export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Whether the browser promised not to clear our storage on its own. */
export async function storageProtected() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) === true;
  } catch {
    return false;
  }
}
