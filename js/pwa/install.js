/**
 * Instalación de la PWA en Chrome (Android y Windows).
 *
 * Captura `beforeinstallprompt`, muestra un botón visible "Instalar app" y
 * lo oculta en cuanto la app queda instalada o el usuario decide no hacerlo.
 */

let deferredPrompt = null;

/**
 * Inicia la captura del evento de instalación.
 * @param {{onAvailable: (available: boolean) => void}} handlers
 */
export function initInstallPrompt({ onAvailable } = {}) {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Sin esto Chrome muestra su propio banner y no permite controlarlo.
    event.preventDefault();
    deferredPrompt = event;
    onAvailable?.(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    onAvailable?.(false);
  });

  // Si ya está instalada, no hay nada que ofrecer.
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    || window.navigator.standalone === true;
  if (standalone) onAvailable?.(false);
}

/** Indica si hay una instalación disponible para ofrecer. */
export function canInstall() {
  return Boolean(deferredPrompt);
}

/**
 * Lanza el diálogo nativo de instalación.
 * @returns {Promise<'accepted'|'dismissed'|'unavailable'>}
 */
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  try {
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    return choice?.outcome ?? 'dismissed';
  } catch {
    return 'unavailable';
  }
}
