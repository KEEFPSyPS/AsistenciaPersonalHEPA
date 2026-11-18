/**
 * Estado compartido de la aplicación (en memoria, sin variables globales).
 * Cualquier vista lee y escribe aquí en vez de usar `window.*`.
 */
import { getDeviceId } from './utils/id.js';
import { createDisposer } from './utils/disposer.js';
import { createRecentErrors } from './utils/recentErrors.js';

/**
 * Suscripciones de Firestore del panel: un CONTENEDOR único de limpieza.
 *
 * Antes era un array al que solo se añadían funciones, así que una consulta que
 * devolvía un objeto `{ unsubscribe }` (rango de fechas) rompía el cierre
 * («X.unsubscribe is not a function»). El contenedor acepta cualquier forma de
 * manija y no se detiene si una falla.
 */
const subscriptionDisposer = createDisposer();

export const state = {
  /** Personas recibidas de Firestore. */
  people: [],
  /** Registros de asistencia recibidos de Firestore. */
  logs: [],
  /** Permisos agrupados por id de persona. */
  permitsByPerson: new Map(),
  /** Incapacidades agrupadas por id de persona. */
  leavesByPerson: new Map(),
  /** Filtros activos del reporte de asistencias. */
  filters: {
    text: '',
    dateStart: '',
    dateEnd: '',
    actions: new Set(),
    origins: new Set(['qr', 'manual']),
  },
  /** Resultado filtrado (o `null` si no se ha filtrado todavía). */
  filteredLogs: null,
  /** Identificador del dispositivo actual. */
  deviceId: getDeviceId(),
  /** Persona en edición (null = alta nueva). */
  editingPersonId: null,
  /** Tipo de registro que se está creando en el modal. */
  recordType: 'permiso',
  /** Suspensión de la administración: solo staff con rol válido. */
  isAdmin: false,
  isSupervisor: false,
  /** Anulaciones por logId para tachar registros en el listado. */
  corrections: new Map(),
  /**
   * Suscripciones activas de Firestore (`unsubscribe()` ya normalizadas).
   * Se conserva como lista para poder inspeccionarla desde el diagnóstico; el
   * alta y la baja pasan SIEMPRE por `trackSubscription`/`clearSubscriptions`.
   */
  unsubscribers: [],
  /** ¿La pestaña de registros de personal está abierta? (A-024) */
  permitsTabOpen: false,
  /** Rango de fechas activo en el panel (A-025): `{ from, to }` o `null`. */
  activeRange: null,
  /** La vista se quedó en el tope de filas del rango (A-025). */
  rangeTruncated: false,
};

/** Busca una persona por id de documento. */
export function personById(personId) {
  return state.people.find((person) => person.id === personId) ?? null;
}

/** Busca una persona por su código personal. */
export function personByCode(code) {
  const normalized = String(code ?? '').toUpperCase();
  return state.people.find((person) => person.code.toUpperCase() === normalized) ?? null;
}

/**
 * Registro local de los últimos errores (máx. 20). Se ve en el diagnóstico
 * del admin y NO sale del dispositivo: solo nombre, mensaje limpio y traza.
 */
export const recentErrors = createRecentErrors();

/**
 * Normaliza una manija de suscripción a una FUNCIÓN de cancelación.
 *
 * Acepta lo que devuelve cada API real del proyecto:
 *  - `onSnapshot(...)` → función `unsubscribe` (Firebase moderno),
 *  - `subscribeLogsRange(...)` → objeto `{ unsubscribe, pageSize }`,
 *  - `{ unsubscribe }` / `{ close }` / `{ dispose }` en general.
 *
 * Es la causa exacta del fallo `X.unsubscribe is not a function`: el
 * contenedor guardaba objetos tal cual y al vaciar los llamaba como función.
 *
 * @param {any} handle
 * @returns {(() => void) | null} función de cancelación o `null` si no sirve
 */
export function toUnsubscribe(handle) {
  if (typeof handle === 'function') return handle;
  if (handle && typeof handle.unsubscribe === 'function') return () => handle.unsubscribe();
  if (handle && typeof handle.close === 'function') return () => handle.close();
  if (handle && typeof handle.dispose === 'function') return () => handle.dispose();
  return null;
}

/**
 * Añade una suscripción al contenedor de limpieza.
 *
 * Ignora `null`/`undefined` (una consulta todavía no creada no debe romper un
 * cierre de sesión) y devuelve la manija normalizada para poder quitarla.
 *
 * @param {any} handle función de cancelación u objeto con `unsubscribe`
 * @returns {(() => void) | null}
 */
export function trackSubscription(handle) {
  const unsubscribe = toUnsubscribe(handle);
  if (!unsubscribe) {
    // Manija inválida: se anota en el registro local con datos genéricos y se
    // sigue (nunca rompe el flujo que la creó).
    recentErrors.add(new TypeError('Manija de suscripción no válida'), { source: 'subscription' });
    return null;
  }
  state.unsubscribers.push(unsubscribe);
  subscriptionDisposer.add(unsubscribe);
  return unsubscribe;
}

/**
 * Cancela todas las suscripciones activas.
 *
 * Cada cancelación va en su propio `try/catch` (vía `createDisposer`): una
 * suscripción ya cerrada o rota no impide cancelar las demás ni continuar con
 * el cierre de sesión. Se puede llamar varias veces sin problema.
 *
 * @returns {{released: number, failed: number}}
 */
export function clearSubscriptions() {
  const result = subscriptionDisposer.disposeAll();
  state.unsubscribers = [];
  return result;
}

/** Devuelve los registros que se están mostrando (filtrados o todos). */
export function visibleLogs() {
  return state.filteredLogs ?? state.logs;
}
