/**
 * Rutas de Firestore en un solo lugar.
 *
 * Si mañana cambian los nombres de colección o la jerarquía, se edita este
 * archivo y nada más. El modelo es:
 *
 *   employees/{personId}
 *     └── permisos/{permisoId}
 *     └── incapacidades/{incapacidadId}
 *   attendance_logs/{logId}
 *   audit_log/{auditId}
 *
 * Los permisos e incapacidades son SUBCOLECCIONES con id de documento
 * propio (nunca índices de un arreglo) para evitar pérdidas de datos cuando
 * dos administradores editan al mismo tiempo.
 */
import { COLLECTIONS } from './config.js';

export const PEOPLE = COLLECTIONS.people;
export const LOGS = COLLECTIONS.attendanceLogs;
export const PERMITS = COLLECTIONS.permits;
export const LEAVES = COLLECTIONS.leaves;
export const AUDIT = COLLECTIONS.audit;

/** Ruta de la colección de personas. */
export const peoplePath = () => [PEOPLE];

/** Ruta del documento de una persona. */
export const personPath = (personId) => [PEOPLE, personId];

/** Ruta de la subcolección de permisos de una persona. */
export const permitsPath = (personId) => [PEOPLE, personId, PERMITS];

/** Ruta de un permiso concreto. */
export const permitPath = (personId, permitId) => [PEOPLE, personId, PERMITS, permitId];

/** Ruta de la subcolección de incapacidades de una persona. */
export const leavesPath = (personId) => [PEOPLE, personId, LEAVES];

/** Ruta de una incapacidad concreta. */
export const leavePath = (personId, leaveId) => [PEOPLE, personId, LEAVES, leaveId];

/** Ruta de la colección de registros de asistencia. */
export const logsPath = () => [LOGS];

/** Ruta de un registro de asistencia. */
export const logPath = (logId) => [LOGS, logId];

/** Ruta de la bitácora de auditoría. */
export const auditPath = () => [AUDIT];
