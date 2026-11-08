/**
 * Pantalla completa para el modo kiosco.
 * Solo se activa cuando el usuario pulsa el botón: nunca de forma automática.
 */

/** Indica si hay una pantalla completa activa. */
export function isFullscreen() {
  return Boolean(document.fullscreenElement);
}

/**
 * Entra o sale de pantalla completa.
 * @returns {Promise<boolean>} estado final
 */
export async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    return true;
  } catch {
    // Algunos navegadores requieren un gesto del usuario; se ignora.
    return false;
  }
}

/** Suscribe un manejador a los cambios de pantalla completa. */
export function onFullscreenChange(handler) {
  const listener = () => handler(isFullscreen());
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}
