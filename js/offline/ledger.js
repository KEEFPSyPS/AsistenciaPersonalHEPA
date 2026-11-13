/**
 * Registro local del ESTADO de los envíos de asistencia.
 *
 * ⚠️ Importante: esta lista NO es una cola de envío. La única cola de envío
 * es la de Firestore (`persistentLocalCache`). Aquí solo se anota qué pasó
 * con cada registro para poder mostrarlo en la interfaz:
 *
 *   pending  → escrito en la caché local, el servidor aún no confirma.
 *   synced   → el servidor confirmó la escritura.
 *   rejected → el servidor rechazó la escritura (reglas o validación).
 *
 * Nunca reescribe ni reenvía documentos por su cuenta: eso produciría
 * duplicados y falsos rechazos cuando las reglas solo permitan `create`.
 * El reintento manual usa el MISMO id y solo tras comprobar con
 * `getDocFromServer` que el documento no existe.
 */
import { OFFLINE, STORAGE_KEYS } from '../config.js';
import { formatDateTime } from '../utils/format.js';

/** Estados posibles de un envío. */
export const SEND_STATE = Object.freeze({
  PENDING: 'pending',
  SYNCED: 'synced',
  REJECTED: 'rejected',
});

/** Lee el registro completo desde localStorage. */
export function readLedger() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.pendingLogs);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Guarda el registro depurando entradas antiguas y en exceso. */
function writeLedger(entries) {
  const retentionMs = OFFLINE.syncedRetentionDays * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const cleaned = entries
    // Los sincronizados se olvidan tras unos días; pendientes y rechazados se conservan.
    .filter((entry) => entry.state !== SEND_STATE.SYNCED || now - entry.updatedAt < retentionMs)
    .slice(0, OFFLINE.maxEntries);
  try {
    localStorage.setItem(STORAGE_KEYS.pendingLogs, JSON.stringify(cleaned));
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue funcionando sin registro.
  }
  return cleaned;
}

/** Añade una entrada al registro (estado pendiente). */
export function addEntry(entry) {
  const entries = readLedger().filter((item) => item.id !== entry.id);
  entries.unshift({
    state: SEND_STATE.PENDING,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    attempts: 0,
    errorCode: '',
    ...entry,
  });
  return writeLedger(entries);
}

/** Actualiza el estado de una entrada existente. */
export function updateEntry(id, changes) {
  const entries = readLedger();
  const index = entries.findIndex((item) => item.id === id);
  if (index === -1) return entries;
  entries[index] = { ...entries[index], ...changes, updatedAt: Date.now() };
  return writeLedger(entries);
}

/** Marca una entrada como sincronizada. */
export function markSynced(id) {
  return updateEntry(id, { state: SEND_STATE.SYNCED, errorCode: '' });
}

/** Marca una entrada como rechazada por el servidor, conservando el motivo. */
export function markRejected(id, errorCode = 'unknown') {
  return updateEntry(id, { state: SEND_STATE.REJECTED, errorCode: String(errorCode) });
}

/** Marca un reintento en curso (incrementa el contador de intentos). */
export function markRetrying(id) {
  const entry = readLedger().find((item) => item.id === id);
  return updateEntry(id, {
    state: SEND_STATE.PENDING,
    errorCode: '',
    attempts: (entry?.attempts ?? 0) + 1,
  });
}

/** Entradas en un estado concreto. */
export function entriesByState(sendState) {
  return readLedger().filter((entry) => entry.state === sendState);
}

/** Interpretación legible de los códigos de error del servidor. */
const ERROR_HINTS = {
  'permission-denied': 'Rechazado por las reglas del servidor',
  'resource-exhausted': 'El servidor está sin cuota; se puede reintentar',
  unavailable: 'Sin conexión con el servidor',
  'not-confirmed': 'No se confirmó en el servidor',
  'enqueue-failed': 'No se pudo guardar en el dispositivo',
  unknown: 'Error desconocido',
};

/**
 * Motivo legible de un rechazo (A-012).
 * @param {string} errorCode código de error de Firestore
 */
export function rejectedReasonLabel(errorCode) {
  const code = String(errorCode ?? '') || 'unknown';
  return ERROR_HINTS[code] ?? `Error del servidor (${code})`;
}

/**
 * Decide si una entrada rechazada admite reintento (A-012).
 * Solo los rechazos por falta de cuota o por conexión: un rechazo de las
 * reglas no se resuelve reintentando.
 * @param {{state: string, errorCode?: string}} entry
 */
export function canRetry(entry) {
  if (!entry || entry.state !== SEND_STATE.REJECTED) return false;
  const code = String(entry.errorCode ?? '');
  return code === 'resource-exhausted' || code === 'unavailable' || code === 'not-confirmed';
}

/** Número de envíos pendientes (sin confirmar por el servidor). */
export function pendingCount() {
  return entriesByState(SEND_STATE.PENDING).length;
}

/** Número de envíos rechazados por el servidor. */
export function rejectedCount() {
  return entriesByState(SEND_STATE.REJECTED).length;
}

/** Vacía el registro (se usa al limpiar datos del dispositivo). */
export function clearLedger() {
  try {
    localStorage.removeItem(STORAGE_KEYS.pendingLogs);
  } catch {
    // Sin acceso al almacenamiento: nada que limpiar.
  }
  return [];
}

/**
 * Exporta los rechazados a CSV.
 *
 * Incluye el `logId` para que el administrador pueda localizar el documento
 * en Firestore o pedir ayuda con el incidente (A-012). Los valores que
 * empiezan con `=`, `+`, `-`, `@`, tabulador o retorno se neutralizan con una
 * comilla simple (A-040, misma regla que en las exportaciones del panel).
 *
 * Las fechas salen con `formatDateTime()`: hora del negocio (America/Mexico_City),
 * no UTC ni la hora del dispositivo. El instante exacto queda además en
 * `fecha_evento_iso` (UTC) para cruzarlo con Firestore.
 *
 * @returns {string} contenido CSV listo para descargar
 */
export function rejectedToCsv() {
  const rows = [
    ['log_id', 'codigo', 'accion', 'origen', 'fecha_evento', 'fecha_evento_iso', 'dispositivo', 'motivo_rechazo', 'registrado'],
  ];
  entriesByState(SEND_STATE.REJECTED).forEach((entry) => {
    const evento = entry.clientTs ?? entry.createdAt;
    rows.push([
      entry.id ?? '',
      entry.personId ?? '',
      entry.action ?? '',
      entry.origin ?? '',
      formatDateTime(evento),
      evento ? new Date(evento).toISOString() : '',
      entry.deviceId ?? '',
      entry.errorCode ?? '',
      formatDateTime(entry.createdAt),
    ]);
  });
  return rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}
