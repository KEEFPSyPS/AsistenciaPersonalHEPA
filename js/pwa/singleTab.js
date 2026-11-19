/**
 * Una sola PESTAÑA ACTIVA por dispositivo (A-005).
 *
 * Dos pestañas de la app en la misma tablet abren dos listeners, dos cámaras y
 * dos colas de sincronización, y una puede aplicar una actualización mientras
 * la otra tiene un registro a medias. Con la Web Locks API:
 *
 *   - La primera pestaña toma el candado `hepa-kiosco`.
 *   - Las demás piden el mismo candado en modo exclusivo; como está tomado,
 *     reciben `null` y muestran un aviso en vez de arrancar la app.
 *   - Al cerrar la pestaña activa, el navegador libera el candado y la
 *     siguiente pestaña que se abra (o se recargue) lo obtiene.
 *
 * Si el navegador no tiene Web Locks, la app arranca igual (sin bloqueo): es
 * una mejora de robustez, no una condición de funcionamiento.
 */

/** Nombre del candado (uno por dispositivo). */
export const LOCK_NAME = 'hepa-kiosco';

/** Clave del canal de actualización (Fase 6: propagación de la versión publicada). */
export const VERSION_CHANNEL = 'hepa-version';

/** ¿El navegador soporta Web Locks? */
export function supportsWebLocks(nav = globalThis.navigator) {
  return Boolean(nav?.locks?.request);
}

/**
 * Intenta quedarse con el candado de pestaña activa.
 *
 * `ifAvailable` es OBLIGATORIO a `true`: si el candado está tomado, el
 * navegador llama al callback con `null` en el acto. Sin esa opción la
 * petición queda EN COLA para siempre y la segunda pestaña nunca recibe
 * respuesta (comprobado en el navegador con `navigator.locks.query()`).
 *
 * @param {{nav?: object, lockName?: string, ifAvailable?: boolean}} [options]
 * @returns {Promise<'primary'|'secondary'|'unsupported'>} `primary` si esta
 *   pestaña puede arrancar; `secondary` si ya hay otra activa.
 */
export async function acquirePrimaryTab({ nav = globalThis.navigator, lockName = LOCK_NAME } = {}) {
  if (!supportsWebLocks(nav)) return 'unsupported';
  return new Promise((resolve) => {
    let resolved = false;
    nav.locks
      .request(lockName, { ifAvailable: true }, (lock) => {
        if (!lock) {
          if (!resolved) {
            resolved = true;
            resolve('secondary');
          }
          return undefined;
        }
        if (!resolved) {
          resolved = true;
          resolve('primary');
        }
        // El candado se mantiene mientras la pestaña siga abierta.
        return new Promise(() => {});
      })
      .catch(() => {
        if (!resolved) {
          resolved = true;
          resolve('unsupported');
        }
      });
  });
}

/** Texto del aviso de la segunda pestaña. */
export const SECONDARY_TAB_MESSAGE =
  'Esta aplicación ya está abierta en otra pestaña de este dispositivo. '
  + 'Usa esa pestaña para registrar. Si cerraste la otra y sigues viendo este aviso, recarga la página.';
