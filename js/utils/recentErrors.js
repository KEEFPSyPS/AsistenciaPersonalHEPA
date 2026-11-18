/**
 * Registro LOCAL de los últimos errores (para la pantalla de diagnóstico).
 *
 * Sin esto, un fallo dentro de un manejador de clic delegado solo existía en
 * la consola del navegador de la tablet y nadie podía saber qué había fallado.
 *
 * Reglas de privacidad (igual que A-015):
 *  - Se guarda SOLO el nombre del error, su mensaje y las primeras líneas de la
 *    traza, y **solo si el mensaje parece del código propio** (ver el filtro de
 *    este módulo consumidor). Los textos de entrada NO se guardan nunca.
 *  - Máximo 20 entradas, en memoria: se pierden al recargar (no van a disco, no
 *    se envían a ningún servicio).
 *  - Nunca se usa para nada que no sea mostrar el diagnóstico al administrador.
 */

/** Máximo de errores guardados. */
export const MAX_RECENT_ERRORS = 20;

/** Líneas de traza guardadas por error. */
export const TRACE_LINES = 3;

/**
 * Patrones que NUNCA deben llegar al registro ni al diagnóstico: un mensaje de
 * Firestore puede incluir rutas (`employees/HEPA-101`) o valores del documento.
 * Son la red de seguridad: el llamador ya evita guardarlos.
 */
const SENSITIVE_PATTERNS = [
  /employee/i,
  /attendance/i,
  /\bhepa\s*-\s*\d/i,
  /correo@/,
  /@[a-z0-9.-]+\.[a-z]{2,}/i,
  /\b\d{4}-\d{2}-\d{2}\b/,
  /permission-denied|permission_denied/i,
  /missing or insufficient permissions/i,
];

/**
 * ¿El texto parece contener datos de personas o rutas de documentos?
 * @param {string} text
 */
export function looksSensitive(text) {
  const value = String(text ?? '');
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * Reduce un error a `{name, message, trace}` sin datos personales.
 *
 * @param {unknown} error
 * @param {{frames?: number}} [options]
 * @returns {{name: string, message: string, trace: string} | null} `null` si
 *   no hay nada seguro que guardar
 */
export function summarizeError(error, { frames = TRACE_LINES } = {}) {
  const name = String(error?.name ?? (typeof error === 'string' ? 'Error' : 'Error')).slice(0, 60);
  const message = String(error?.message ?? error ?? '').trim();
  if (!message) return null;
  if (looksSensitive(message)) {
    // Se conserva solo el nombre: sirve para saber que hubo un fallo sin
    // exponer rutas ni datos. El mensaje se sustituye por uno neutro.
    return { name, message: 'Error interno (detalle oculto por privacidad)', trace: '' };
  }
  const stack = String(error?.stack ?? '')
    .split('\n')
    // La primera línea del `stack` repite «Nombre: mensaje»: se omiten las
    // líneas que no son marcos de pila.
    .filter((line) => /^\s+at\s/.test(line))
    .slice(0, frames)
    .map((line) => line.trim().slice(0, 160));
  return { name, message: message.slice(0, 200), trace: stack.join('\n') };
}

/**
 * Crea un registro local de últimos errores.
 *
 * @param {object} [options]
 * @param {number} [options.limit] máximo de entradas (20)
 * @param {() => number} [options.now] reloj
 * @param {(entry: object) => void} [options.onChange] aviso de cambio
 */
export function createRecentErrors({ limit = MAX_RECENT_ERRORS, now = () => Date.now(), onChange } = {}) {
  /** Entradas más recientes primero. */
  let entries = [];

  return {
    /**
     * Apunta un error. Devuelve la entrada guardada o `null` si se descartó.
     * @param {unknown} error
     * @param {{source?: string}} [meta]
     */
    add(error, { source = 'app' } = {}) {
      const summary = summarizeError(error);
      if (!summary) return null;
      const entry = { at: now(), source: String(source).slice(0, 40), ...summary };
      entries = [entry, ...entries].slice(0, Math.max(1, limit));
      try {
        onChange?.(entry);
      } catch {
        // El aviso de cambio no puede romper el registro del error.
      }
      return entry;
    },
    /** Entradas guardadas (más reciente primero), en copia. */
    list() {
      return entries.map((entry) => ({ ...entry }));
    },
    /** Vacía el registro (botón del diagnóstico). */
    clear() {
      entries = [];
    },
    /** Cuántos errores hay guardados. */
    size() {
      return entries.length;
    },
  };
}
