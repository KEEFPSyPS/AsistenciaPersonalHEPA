/**
 * CONTRATO DE ESQUEMA con el que ya está publicado.
 *
 * La versión publicada sigue escribiendo en la MISMA base de datos, así que
 * cualquier documento que escriba la app debe tener EXACTAMENTE estas claves.
 * Si una clave aparece o desaparece, dispositivos con versiones distintas
 * dejarían de entenderse (o las reglas rechazarían la escritura).
 *
 * Las señales de estado (por ejemplo «hora sin verificar») viven SOLO en la
 * cola local del dispositivo, NUNCA en estos documentos.
 */

/**
 * `attendance_logs/<uuid>` (`js/repository.js` → `createLog`).
 *
 * Claves que VIAJAN AL SERVIDOR: las que arma `registrarAsistencia` (`log`,
 * sin contar `id`, que es el nombre del documento) más las que añade
 * `createLog` en el servidor (`ts`, `syncStatus`, `createdBy`).
 *
 * `tz` se calcula en el cliente para `dayKey`, pero `createLog` NO lo envía:
 * por eso no está en esta lista (y no debe añadirse sin cambiar el contrato de
 * la versión publicada).
 */
export const CLAVES_ATTENDANCE_LOG = Object.freeze([
  'personId',
  'personName',
  'personRole',
  'action',
  'origin',
  'clientTs',
  'dayKey',
  'deviceId',
  'ts',
  'syncStatus',
  'createdBy',
]);

/** Claves del objeto `log` que se arma antes de `createLog` (incluye `tz` local e `id`). */
export const CLAVES_LOG_EN_CLIENTE = Object.freeze([
  'personId',
  'personName',
  'personRole',
  'action',
  'origin',
  'clientTs',
  'dayKey',
  'deviceId',
  'syncStatus',
  'tz',
]);

/** `employees/<codigo>` (alta): `createPerson`. */
export const CLAVES_EMPLEADO_ALTA = Object.freeze(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt']);

/** `employees/<codigo>` (edición): `updatePerson` (no reescribe `createdAt`). */
export const CLAVES_EMPLEADO_EDICION = Object.freeze(['code', 'name', 'role', 'active', 'photoUrl']);

/** `employees/<codigo>/permisos/<id>`: `createPermit`. */
export const CLAVES_PERMISO = Object.freeze(['motivo', 'fecha', 'createdAt']);

/** `employees/<codigo>/incapacidades/<id>`: `createLeave`. */
export const CLAVES_INCAPACIDAD = Object.freeze(['tipo', 'inicio', 'fin', 'createdAt']);

/** `attendance_corrections/<logId>`: `cancelLog`. */
export const CLAVES_CORRECCION = Object.freeze(['logId', 'motivo', 'by', 'ts']);

/** `settings/kiosk_index`: `writeKioskIndex` (y las claves de cada persona). */
export const CLAVES_INDICE_KIOSCO = Object.freeze(['updatedAt', 'people']);
export const CLAVES_INDICE_PERSONA = Object.freeze(['code', 'name', 'active']);

/** `audit_log/<id>`: `writeAudit`. */
export const CLAVES_AUDITORIA = Object.freeze(['actorUid', 'actorEmail', 'action', 'targetPath', 'changedFields', 'ts']);

/**
 * Todas las colecciones que escribe la app, con su contrato.
 * La prueba recorre esta lista: si se añade una escritura, hay que declararla.
 */
export const ESQUEMAS = Object.freeze({
  attendance_logs: CLAVES_ATTENDANCE_LOG,
  employees_alta: CLAVES_EMPLEADO_ALTA,
  employees_edicion: CLAVES_EMPLEADO_EDICION,
  permisos: CLAVES_PERMISO,
  incapacidades: CLAVES_INCAPACIDAD,
  attendance_corrections: CLAVES_CORRECCION,
  kiosk_index: CLAVES_INDICE_KIOSCO,
  audit_log: CLAVES_AUDITORIA,
});

/** Claves que NUNCA deben llegar a un documento (solo viven en local). */
export const CLAVES_SOLO_LOCALES = Object.freeze(['clockUnverified', 'horaSinVerificar']);

/**
 * Compara las claves reales de un documento con las del contrato.
 *
 * @param {string[]} reales
 * @param {readonly string[]} esperadas
 * @returns {{ok: boolean, sobran: string[], faltan: string[]}}
 */
export function compararEsquema(reales = [], esperadas = []) {
  const conjuntoReal = new Set(reales);
  const conjuntoEsperado = new Set(esperadas);
  const sobran = [...conjuntoReal].filter((clave) => !conjuntoEsperado.has(clave));
  const faltan = [...conjuntoEsperado].filter((clave) => !conjuntoReal.has(clave));
  return { ok: sobran.length === 0 && faltan.length === 0, sobran, faltan };
}
