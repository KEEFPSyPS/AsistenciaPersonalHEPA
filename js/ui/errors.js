/**
 * Manejador GLOBAL de errores (A-015).
 *
 * Sin esto, un error no capturado deja la app muda o (peor) muestra en la
 * consola y en el aviso el texto crudo de Firebase, que puede incluir la ruta
 * del documento (`employees/HEPA-101`) o datos de la persona.
 *
 * Reglas:
 *  - El mensaje que ve el usuario es SIEMPRE genérico y en español.
 *  - Nunca se muestran datos personales, rutas ni códigos de error internos.
 *  - Se evita el bucle: un error dentro del propio manejador no se reenvía.
 *  - Los errores de «tipo» (Script error., ResizeObserver…) se ignoran.
 */

/** Mensaje genérico mostrado al usuario. */
export const GENERIC_ERROR_MESSAGE = 'Ocurrió un problema inesperado. Vuelve a intentarlo.';

/** Máximo de avisos por minuto para no inundar la pantalla. */
export const MAX_NOTICES_PER_MINUTE = 3;

/** Errores conocidos que no deben molestar al usuario. */
const IGNORED_PATTERNS = [
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /The user aborted a request/i,
  /play\(\) request was interrupted/i,
  /AbortError/i,
];

/**
 * Indica si un error debe ignorarse (ruido del navegador).
 * @param {{message?: string, name?: string}|string} error
 */
export function shouldIgnoreError(error) {
  const message = typeof error === 'string' ? error : String(error?.message ?? '');
  return IGNORED_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Instala los manejadores globales.
 *
 * @param {object} [options]
 * @param {(message: string) => void} [options.onError] normalmente un toast
 * @param {() => void} [options.onReloadHint] se llama si el error puede deberse
 *   a un chunk viejo tras una actualización
 * @param {() => number} [options.now] reloj (para limitar avisos)
 * @param {object} [options.target] ventana (por defecto `window`)
 */
export function installGlobalErrorHandlers({
  onError,
  onReloadHint,
  now = () => Date.now(),
  target = globalThis.window,
} = {}) {
  if (!target?.addEventListener) return () => {};
  let windowStart = 0;
  let shown = 0;

  const notify = (error) => {
    if (shouldIgnoreError(error)) return;
    const current = now();
    if (current - windowStart > 60_000) {
      windowStart = current;
      shown = 0;
    }
    if (shown >= MAX_NOTICES_PER_MINUTE) return;
    shown += 1;
    // El mensaje es SIEMPRE el genérico: nunca el texto crudo del error, que
    // podría incluir rutas (`employees/HEPA-101`) u otros datos.
    onError?.(GENERIC_ERROR_MESSAGE);
  };

  const onWindowError = (event) => {
    // Un fallo al cargar un chunk tras una actualización se puede resolver
    // recargando: se avisa en lugar de dejar una pantalla muerta.
    const message = String(event?.message ?? '');
    if (/Failed to fetch dynamically imported module|Importing a module script failed/i.test(message)) {
      onReloadHint?.();
      return;
    }
    notify(event?.error ?? message);
  };

  const onUnhandledRejection = (event) => {
    notify(event?.reason);
  };

  target.addEventListener('error', onWindowError);
  target.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    target.removeEventListener('error', onWindowError);
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
