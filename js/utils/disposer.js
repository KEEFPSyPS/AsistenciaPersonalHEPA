/**
 * Contenedor de limpieza reutilizable.
 *
 * Un solo lugar para guardar «manijas» de cancelación de cualquier tipo —
 * funciones, objetos con `unsubscribe()` / `close()` / `remove()` /
 * `dispose()` / `abort()`, promesas, temporizadores — y soltarlas todas de
 * golpe sin que una falla rompa el resto.
 *
 * Reglas (aprendidas del error `Fe.unsubscribe is not a function`):
 *  - `null` / `undefined` se ignoran sin error (una consulta que aún no se ha
 *    suscrito no debe romper un cierre de sesión).
 *  - Cada elemento se suelta dentro de su propio `try/catch`: una manija
 *    inválida o que lanza no impide soltar las demás.
 *  - El registro de un fallo es GENÉRICO: nunca incluye mensajes de Firestore
 *    (podían llevar rutas como `employees/HEPA-101`) ni datos de personas.
 *  - `disposeAll()` se puede llamar cuantas veces haga falta.
 */

/**
 * Métodos que se aceptan en un objeto manija (funciones que lo sueltan).
 *
 * Orden deliberado: `unsubscribe` primero, porque una suscripción de Firestore
 * también expone `remove()` (método de una LISTA, no de la suscripción) y no
 * se debe llamar nunca en su lugar.
 */
const HANDLE_METHODS = ['unsubscribe', 'close', 'dispose', 'remove', 'abort'];

/**
 * Crea un contenedor de limpieza.
 *
 * @param {object} [options]
 * @param {(info: {kind: string, name?: string}) => void} [options.onError]
 *   se llama por cada manija que no se pudo soltar (datos genéricos)
 * @returns {{add: Function, disposeAll: Function, size: Function, disposeCount: Function}}
 */
export function createDisposer({ onError } = {}) {
  /** Manijas pendientes, en orden de alta. */
  let handles = [];
  /** Llamadas a `disposeAll()` (diagnóstico). */
  let disposals = 0;

  /** Informa de un fallo SIN datos personales. */
  const report = (kind, name) => {
    try {
      onError?.({ kind, ...(name ? { name } : {}) });
    } catch {
      // Un manejador de informes que falla no debe romper la limpieza.
    }
  };

  /**
   * Suelta UNA manija. Devuelve `true` si se soltó y `false` si no había nada
   * que soltar; lanza si la manija en sí falla (lo captura `disposeAll`).
   */
  const release = (handle) => {
    if (handle === null || handle === undefined) return false;
    if (typeof handle === 'function') {
      handle();
      return true;
    }
    if (typeof handle === 'object' || typeof handle === 'number') {
      for (const method of HANDLE_METHODS) {
        if (typeof handle[method] === 'function') {
          handle[method]();
          return true;
        }
      }
    }
    throw new TypeError('La manija no se puede soltar');
  };

  return {
    /**
     * Añade una manija. Acepta funciones, objetos con `unsubscribe`/`close`/
     * `remove`, temporizadores (números) y PROMESAS.
     *
     * De una promesa se guarda una ENVOLTURA ya resuelta: si la manija no
     * llega, añadir la promesa no deja nada sin capturar; si la consulta falla,
     * la promesa original es la que informa a quien la esperaba.
     *
     * @param {any} handle
     * @returns {any} la misma manija (o la promesa envuelta)
     */
    add(handle) {
      if (handle === null || handle === undefined) return handle;
      if (typeof handle.then === 'function') {
        const tracked = Promise.resolve(handle).then(
          (resolved) => {
            // La manija puede ser una FUNCIÓN: se marca la envoltura para no
            // confundirla con una promesa más al vaciar.
            handles.push({ value: resolved });
            return resolved;
          },
          () => {
            report('promise');
            return undefined;
          },
        );
        return tracked;
      }
      handles.push(handle);
      return handle;
    },

    /**
     * Suelta TODAS las manijas y vacía el contenedor. Seguro llamarlo varias
     * veces y seguro si alguna manija lanza. Devuelve cuántas se soltaron.
     *
     * @returns {{released: number, failed: number}}
     */
    disposeAll() {
      const pending = handles;
      handles = [];
      disposals += 1;
      let released = 0;
      let failed = 0;
      pending.forEach((entry) => {
        try {
          const handle = entry !== null && typeof entry === 'object' && 'value' in entry ? entry.value : entry;
          if (release(handle)) released += 1;
        } catch {
          failed += 1;
          // Nombre del método (si lo había) para poder depurar sin datos.
          const target = entry !== null && typeof entry === 'object' && 'value' in entry ? entry.value : entry;
          const name = HANDLE_METHODS.find((method) => typeof target?.[method] === 'function');
          report(typeof target === 'function' ? 'function' : name ?? typeof target, name);
        }
      });
      return { released, failed };
    },

    /** Manijas pendientes. */
    size() {
      return handles.length;
    },

    /** Llamadas a `disposeAll()` hasta ahora. */
    disposeCount() {
      return disposals;
    },
  };
}

/**
 * Crea un contenedor y devuelve también la limpieza ya lista para usar como
 * manija (`unsubscribe`-like), útil para pasarla como callback.
 *
 * @param {object} [options] mismas opciones que `createDisposer`
 */
export function createCleanupGroup(options = {}) {
  const disposer = createDisposer(options);
  return {
    disposer,
    add: (handle) => disposer.add(handle),
    disposeAll: () => disposer.disposeAll(),
  };
}
