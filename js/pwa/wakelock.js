/**
 * Screen Wake Lock: mantiene la pantalla encendida en el kiosco.
 *
 * La solicitud se pierde al pasar la pestaña a segundo plano, así que se
 * vuelve a pedir en `visibilitychange`. Si el navegador no lo soporta, falla
 * en silencio sin afectar a la aplicación.
 */

let lock = null;
let wanted = false;

async function acquire() {
  if (!wanted || lock) return;
  const wakeLock = navigator.wakeLock;
  if (!wakeLock?.request) return;
  try {
    lock = await wakeLock.request('screen');
    lock.addEventListener?.('release', () => {
      lock = null;
    });
  } catch {
    // Sin permiso o sin soporte: la app sigue funcionando normalmente.
    lock = null;
  }
}

async function release() {
  if (!lock) return;
  try {
    await lock.release();
  } catch {
    // Ya liberado por el navegador.
  }
  lock = null;
}

/**
 * Activa el bloqueo de pantalla.
 * @returns {Promise<boolean>} si quedó activo
 */
export async function enableWakeLock() {
  wanted = true;
  await acquire();
  document.addEventListener('visibilitychange', handleVisibility);
  return Boolean(lock);
}

/** Desactiva el bloqueo de pantalla. */
export async function disableWakeLock() {
  wanted = false;
  document.removeEventListener('visibilitychange', handleVisibility);
  await release();
}

function handleVisibility() {
  if (document.visibilityState === 'visible') {
    void acquire();
  }
}

/** Indica si el bloqueo está activo (para diagnóstico). */
export function isWakeLockActive() {
  return Boolean(lock);
}

/** Indica si el navegador soporta la API. */
export function isWakeLockSupported() {
  return Boolean(navigator.wakeLock?.request);
}
