/**
 * Lógica de negocio de la asistencia.
 *
 * Este módulo NO toca el DOM ni conoce la interfaz: recibe el código y la
 * acción, valida, aplica anti-duplicado y bloqueos, y escribe el registro.
 * Tanto el lector QR como el teclado táctil pasan por la MISMA función
 * `registrarAsistencia()`, de modo que en la Fase 3 solo haya que cambiar su
 * interior (cola offline) sin tocar la interfaz.
 *
 * Las dependencias (repositorio y reloj) se pueden inyectar para probar la
 * lógica sin red ni emulador (ver tests/asistencia.test.js).
 */
import { ACTIONS, MANUAL_ENTRY, ORIGINS, SYNC_STATUS } from './config.js';
import { createLog, getPersonByCode } from './repository.js';
import { state } from './state.js';
import { dayKeyOf, secondsBetween } from './utils/format.js';
import { isValidCode, normalizeCode } from './utils/id.js';

/** Estados posibles de una operación de registro. */
export const RESULT = Object.freeze({
  OK: 'ok',
  CREATED: 'created',
  INVALID_CODE: 'invalid-code',
  INVALID_ACTION: 'invalid-action',
  EMPTY_CODE: 'empty-code',
  NOT_FOUND: 'not-found',
  INACTIVE: 'inactive',
  DUPLICATE: 'duplicate',
  LOCKED: 'locked',
  SAVE_FAILED: 'save-failed',
});

/* ------------------------------ Estado interno ------------------------------ */

let failedAttempts = 0;
let lockoutUntil = 0;
/** Registros recientes en memoria: clave `personId|action` → epoch ms. */
const recentChecks = new Map();

/** Dependencias por defecto (producción). */
const defaultDeps = {
  getPersonByCode,
  createLog,
  now: () => Date.now(),
};

let deps = { ...defaultDeps };

/**
 * Sustituye las dependencias (solo para pruebas).
 * @param {Partial<typeof defaultDeps>} overrides
 */
export function __setDependencies(overrides = {}) {
  deps = { ...defaultDeps, ...overrides };
}

/** Restaura dependencias de producción y limpia el estado interno. */
export function __reset() {
  deps = { ...defaultDeps };
  failedAttempts = 0;
  lockoutUntil = 0;
  recentChecks.clear();
}

/* ---------------------------- Control de intentos ---------------------------- */

/** Segundos restantes de bloqueo (0 si no hay bloqueo activo). */
export function lockoutRemainingSeconds() {
  if (!lockoutUntil) return 0;
  const remaining = Math.ceil((lockoutUntil - deps.now()) / 1000);
  if (remaining <= 0) {
    lockoutUntil = 0;
    failedAttempts = 0;
    return 0;
  }
  return remaining;
}

/** Registra un intento fallido; devuelve los segundos de bloqueo (0 si sigue libre). */
export function registerFailedAttempt() {
  failedAttempts += 1;
  if (failedAttempts < MANUAL_ENTRY.maxFailedAttempts) return 0;
  failedAttempts = 0;
  lockoutUntil = deps.now() + MANUAL_ENTRY.lockoutSeconds * 1000;
  return MANUAL_ENTRY.lockoutSeconds;
}

/** Intentos fallidos acumulados (para pruebas y mensajes). */
export function failedAttemptsCount() {
  return failedAttempts;
}

/** Limpia intentos y bloqueo (tras un registro correcto). */
export function clearAttempts() {
  failedAttempts = 0;
  lockoutUntil = 0;
}

/* ------------------------------ Anti-duplicado ------------------------------ */

/**
 * Indica si ya se registró la misma acción para la misma persona dentro de
 * la ventana configurada (`MANUAL_ENTRY.duplicateWindowSeconds`).
 */
export function isDuplicate(personId, actionId, now = deps.now()) {
  const recent = recentChecks.get(`${personId}|${actionId}`);
  if (recent && Math.abs(now - recent) < MANUAL_ENTRY.duplicateWindowSeconds * 1000) return true;

  return state.logs.some((log) => (
    log.personId === personId
    && log.action === actionId
    && secondsBetween(log.clientTs, now) < MANUAL_ENTRY.duplicateWindowSeconds
  ));
}

/** Marca un check como recién registrado (memoria de la ventana anti-duplicado). */
function rememberCheck(personId, actionId, at) {
  recentChecks.set(`${personId}|${actionId}`, at);
}


function result(code, ok, extra = {}) {
  return { ok, code, ...extra };
}


/* --------------------------------- Registro --------------------------------- */

/**
 * Valida un código SIN registrar nada (paso previo a la confirmación).
 * @param {string} rawCode
 * @returns {Promise<{ok:boolean, code:string, person?:object, seconds?:number}>}
 */
export async function validarCodigo(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return result(RESULT.EMPTY_CODE, false);
  if (!isValidCode(code)) return result(RESULT.INVALID_CODE, false);

  const remaining = lockoutRemainingSeconds();
  if (remaining > 0) return result(RESULT.LOCKED, false, { seconds: remaining });

  const person = await deps.getPersonByCode(code);
  if (!person) {
    const lockout = registerFailedAttempt();
    return result(lockout > 0 ? RESULT.LOCKED : RESULT.NOT_FOUND, false, { seconds: lockout });
  }
  if (person.active === false) return result(RESULT.INACTIVE, false, { person });

  return result(RESULT.OK, true, { person });
}

/**
 * Registra un check de asistencia. ÚNICA ruta de escritura del kiosco.
 *
 * @param {{code?: string, action: string, origin?: 'qr'|'manual', person?: object}} input
 *   `person` permite reutilizar la persona ya validada en la confirmación.
 * @returns {Promise<{ok:boolean, code:string, person?:object, action?:object, logId?:string}>}
 */
export async function registrarAsistencia({ code = '', action, origin = ORIGINS.QR, person = null }) {
  if (!ACTIONS[action]) return result(RESULT.INVALID_ACTION, false);

  const remaining = lockoutRemainingSeconds();
  if (remaining > 0) return result(RESULT.LOCKED, false, { seconds: remaining });

  const validation = person ? result(RESULT.OK, true, { person }) : await validarCodigo(code);
  if (!validation.ok) return validation;

  const target = validation.person;
  const now = deps.now();

  if (isDuplicate(target.id, action, now)) {
    return result(RESULT.DUPLICATE, false, { person: target });
  }

  const log = {
    personId: target.id,
    personName: target.name,
    personRole: target.role,
    action,
    origin,
    clientTs: now,
    dayKey: dayKeyOf(now),
    deviceId: state.deviceId,
    syncStatus: SYNC_STATUS.SYNCED,
  };

  try {
    const logId = await deps.createLog(log);
    rememberCheck(target.id, action, now);
    clearAttempts();
    return result(RESULT.CREATED, true, { person: target, action: ACTIONS[action], logId });
  } catch (error) {
    return result(RESULT.SAVE_FAILED, false, { person: target, error });
  }
}
