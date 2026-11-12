/**
 * Estado compartido de la aplicación (en memoria, sin variables globales).
 * Cualquier vista lee y escribe aquí en vez de usar `window.*`.
 */
import { getDeviceId } from './utils/id.js';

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
  /** Suscripciones activas de Firestore, para cancelarlas al salir. */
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

/** Añade una función de cancelación de suscripción. */
export function trackSubscription(unsubscribe) {
  if (typeof unsubscribe === 'function') state.unsubscribers.push(unsubscribe);
}

/** Cancela todas las suscripciones activas. */
export function clearSubscriptions() {
  state.unsubscribers.forEach((unsubscribe) => {
    try {
      unsubscribe();
    } catch {
      // Una suscripción ya cancelada no debe romper el cierre de sesión.
    }
  });
  state.unsubscribers = [];
}

/** Devuelve los registros que se están mostrando (filtrados o todos). */
export function visibleLogs() {
  return state.filteredLogs ?? state.logs;
}
