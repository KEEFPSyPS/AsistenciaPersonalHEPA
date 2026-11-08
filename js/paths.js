/**
 * Rutas de Firestore en un solo lugar.
 *
 * Modelo de datos:
 *
 *   employees/{CODE}              ← el id del documento ES el código normalizado
 *     └── permisos/{permisoId}
 *     └── incapacidades/{incapacidadId}
 *   attendance_logs/{logId}
 *   audit_log/{auditId}
 *   settings/kiosk_index
 *
 * Usar el código como id del documento permite que el kiosco resuelva a una
 * persona con una lectura de UN solo documento (`get`), sin consultar la
 * colección (`list`). En la Fase 5 las reglas podrán negar `list` al rol
 * kiosco sin romper el registro.
 *
 * Los permisos e incapacidades son SUBCOLECCIONES con id de documento
 * propio (nunca índices de un arreglo) para evitar pérdida de datos cuando
 * dos administradores editan al mismo tiempo.
 */
import { COLLECTIONS, KIOSK_INDEX_DOC } from './config.js';

export const PEOPLE = COLLECTIONS.people;
export const LOGS = COLLECTIONS.attendanceLogs;
export const PERMITS = COLLECTIONS.permits;
export const LEAVES = COLLECTIONS.leaves;
export const AUDIT = COLLECTIONS.audit;
export const SETTINGS = COLLECTIONS.settings;

/** Ruta de la colección de personas. */
export const peoplePath = () => [PEOPLE];

/**
 * Ruta del documento de una persona.
 * El identificador es el código ya normalizado (mayúsculas, sin espacios).
 */
export const personPath = (code) => [PEOPLE, code];

/** Ruta de la subcolección de permisos de una persona. */
export const permitsPath = (code) => [...personPath(code), PERMITS];

/** Ruta de un permiso concreto. */
export const permitPath = (code, permitId) => [...personPath(code), PERMITS, permitId];

/** Ruta de la subcolección de incapacidades de una persona. */
export const leavesPath = (code) => [...personPath(code), LEAVES];

/** Ruta de una incapacidad concreta. */
export const leavePath = (code, leaveId) => [...personPath(code), LEAVES, leaveId];

/** Ruta de la colección de registros de asistencia. */
export const logsPath = () => [LOGS];

/** Ruta de un registro de asistencia. */
export const logPath = (logId) => [LOGS, logId];

/** Ruta de la bitácora de auditoría. */
export const auditPath = () => [AUDIT];

/** Ruta del índice mínimo del kiosco (se usa a partir de la Fase 3). */
export const kioskIndexPath = () => [SETTINGS, KIOSK_INDEX_DOC];
