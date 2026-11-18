/**
 * Envoltorio para manejadores de eventos DELEGADOS (A-015 bis).
 *
 * Un `addEventListener('click', async () => { await … })` que falla deja una
 * promesa rechazada sin capturar: el navegador la reporta como
 * «Uncaught (in promise)» y la tablet se queda sin ninguna pista visible. El
 * caso real fue `Fe.unsubscribe is not a function` dentro de «Filtrar».
 *
 * `guardHandler` convierte ese manejador en uno que:
 *  - atrapa CUALQUIER error (síncrono o de la promesa),
 *  - muestra el mensaje GENÉRICO de `MESSAGES.genericError` (nunca el texto
 *    crudo, que puede llevar rutas o datos),
 *  - lo apunta en el registro local de «últimos errores» que se ve en el
 *    diagnóstico del admin (solo nombre, mensaje limpio y 3 marcos de traza).
 *
 * No se usa en todos los manejadores a propósito: en los formularios el error
 * se muestra junto al campo (mensaje claro y accionable), no con un aviso
 * genérico. Aquí se usa en los que actúan sobre datos ya cargados.
 */
import { MESSAGES } from '../config.js';

/**
 * Envuelve un manejador de eventos.
 *
 * @param {(event: Event) => any} handler
 * @param {object} [options]
 * @param {string} [options.source] etiqueta corta para el registro (`admin`, …)
 * @param {(error: unknown, meta: {source: string}) => void} [options.onError]
 *   normalmente `recentErrors.add`
 * @param {(message: string) => void} [options.notify] normalmente `showToast`
 * @returns {(event: Event) => Promise<void>} manejador seguro
 */
export function guardHandler(handler, { source = 'app', onError, notify } = {}) {
  return async function guardedHandler(event) {
    try {
      await handler(event);
    } catch (error) {
      try {
        onError?.(error, { source });
      } catch {
        // El registro de errores no puede provocar otro error.
      }
      try {
        notify?.(MESSAGES.genericError);
      } catch {
        // Sin interfaz disponible: queda el registro.
      }
    }
  };
}
