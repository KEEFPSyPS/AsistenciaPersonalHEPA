/**
 * Lógica de negocio de la asistencia: registro de checks, anti-duplicado,
 * validación de códigos y estado local de intentos.
 *
 * Este módulo NO toca el DOM: recibe datos y devuelve resultados, para
 * poder probarlo y reutilizarlo desde el kiosco (QR o manual).
 */
import { ACTIONS, MANUAL_ENTRY, MESSAGES, ORIGINS, SYNC_STATUS } from './config.js';
import { createLog, findPersonByCode } from './repository.js';
import { state } from './state.js';
import { dayKeyOf, secondsBetween } from './utils/format.js';

/** Intentos fallidos por código en esta sesión del dispositivo. */
const failedAttempts = new Map();
/** Bloqueos temporales activos (epoch ms de fin). */
const lockouts = new Map();

/** Resultado de una operación de registro. */
function result(ok, code, extra = {}) {
  return { ok, code, ...extra };
}

/** Indica si el dispositivo está bloqueado por intentos fallidos. */
export function lockoutRemainingSeconds() {
  const until = lockouts.get('kiosco');
  if (!until) return 0;
  const remaining = Math.ceil((until - Date.now()) / 1000);
  if (remaining <= 0) {
    lockouts.delete('kiosco');
    failedAttempts.clear();
    return 0;
  }
  return remaining;
}

/** Registra un intento fallido y devuelve los segundos de bloqueo (0 si no aplica). */
function registerFailure() {
  const attempts = (failedAttempts.get('kiosco') ?? 0) + 1;
  failedAttempts.set('kiosco', attempts);
  if (attempts < MANUAL_ENTRY.maxFailedAttempts) return 0;
  lockouts.set('kiosco', Date.now() + MANUAL_ENTRY.lockoutSeconds * 1000);
  failedAttempts.clear();
  return MANUAL_ENTRY.lockoutSeconds;
}

/** Limpia los contadores al registrarse correctamente. */
function clearFailures() {
  failedAttempts.clear();
  lockouts.delete('kiosco');
}

/**
 * Busca a la persona y valida que pueda registrar.
 * @param {string} code
 */
function resolvePerson(code) {
  const normalized = String(code ?? '').toUpperCase();
  const person = state.people.find((item) => item.code.toUpperCase() === normalized) ?? null;
  if (!person) return { error: 'not-found' };
  if (person.active === false) return { error: 'inactive' };
  return { person };
}

/**
 * Comprueba si ya existe un check idéntico reciente en memoria
 * (anti-duplicado configurable en `MANUAL_ENTRY.duplicateWindowSeconds`).
 */
function isDuplicate(personId, actionId) {
  return state.logs.some((log) => (
    log.personId === personId &&
    log.action === actionId &&
    secondsBetween(log.clientTs) < MANUAL_ENTRY.duplicateWindowSeconds
  ));
}

/**
 * Registra un check de asistencia.
 * @param {{code: string, action: string, origin: 'qr'|'manual'}} input
 * @returns {Promise<{ok:boolean, code:string, person?:object, action?:object, logId?:string}>}
 */
export async function registerCheck({ code, action, origin = ORIGINS.QR }) {
  if (!ACTIONS[action]) return result(false, 'invalid-action');
  if (!code) return result(false, 'empty-code');

  let person = resolvePerson(code).person;
  if (!person) {
    // Si el código no está en la caché local (kiosco recién abierto), se consulta Firestore.
    person = await findPersonByCode(code);
    if (!person) {
      const lockout = registerFailure();
      return result(false, lockout > 0 ? 'locked' : 'not-found', { seconds: lockout });
    }
    if (person.active === false) return result(false, 'inactive');
  }

  if (isDuplicate(person.id, action)) {
    return result(false, 'duplicate', { person });
  }

  const clientTs = Date.now();
  const log = {
    personId: person.id,
    personName: person.name,
    personRole: person.role,
    action,
    origin,
    clientTs,
    dayKey: dayKeyOf(clientTs),
    deviceId: state.deviceId,
    syncStatus: SYNC_STATUS.SYNCED,
  };

  try {
    const logId = await createLog(log);
    clearFailures();
    return result(true, 'created', { person, action: ACTIONS[action], logId });
  } catch (error) {
    // Sin red: el registro queda pendiente (la cola offline llega en la Fase 3).
    return result(false, 'save-failed', { person, error });
  }
}

/** Traduce el código de resultado a un mensaje para el usuario. */
export function messageFor(outcome) {
  switch (outcome.code) {
    case 'not-found':
      return MESSAGES.notFoundCode;
    case 'inactive':
      return MESSAGES.inactivePerson;
    case 'duplicate':
      return MESSAGES.duplicateCheck;
    case 'locked':
      return MESSAGES.tooManyAttempts.replace('{seconds}', String(outcome.seconds ?? 0));
    case 'invalid-action':
      return MESSAGES.selectActionFirst;
    case 'empty-code':
      return 'Escribe o escanea un código.';
    case 'save-failed':
      return MESSAGES.offline;
    default:
      return MESSAGES.genericError;
  }
}
