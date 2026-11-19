/**
 * Lógica de negocio de la asistencia con soporte offline.
 *
 * Este módulo NO toca el DOM ni conoce la interfaz: recibe el código y la
 * acción, valida (con red o con el índice local), aplica anti-duplicado,
 * bloqueos, y escribe el registro. Tanto el lector QR como el teclado pasan
 * por la MISMA función `registrarAsistencia()`.
 *
 * Diseño offline:
 *  - La ÚNICA cola de envío es la caché persistente de Firestore. El
 *    registro se escribe con `setDoc` sobre un id UUID generado aquí, por lo
 *    que el envío es idempotente y nunca duplica.
 *  - `registrarAsistencia()` NO espera al servidor: confirma al usuario en
 *    cuanto la escritura entra en la caché local y deja que Firestore
 *    sincronice.
 *  - La promesa de `setDoc` se observa aparte: al resolverse marca el envío
 *    como sincronizado y al rechazarse lo marca como rechazado con su
 *    código de error (nunca se pierde en silencio).
 */
import { ACTIONS, MANUAL_ENTRY, ORIGINS, SYNC_STATUS, TIME_ZONE } from './config.js';
import { createLog, getPersonByCode, logExistsOnServer, retryLog } from './repository.js';
import { state } from './state.js';
import { dayKeyOf, secondsBetween } from './utils/format.js';
import { createUuid, isValidCode, normalizeCode } from './utils/id.js';
import { isOnline } from './firebase.js';
import {
  clearFailedAttempts,
  failedAttempts as readFailedAttempts,
  hasRecentCheck,
  incrementFailedAttempt,
  lockoutRemaining as readLockoutRemaining,
  rememberCheck as persistCheck,
} from './offline/counters.js';
import { findInIndex, hasLocalIndex } from './offline/kioskIndex.js';
import {
  SEND_STATE,
  addEntry,
  canRetry,
  markRejected,
  markRetrying,
  markSynced,
  readLedger,
} from './offline/ledger.js';
import { clockStatus } from './offline/timeSync.js';

/** Estados posibles de una operación de registro. */
export const RESULT = Object.freeze({
  OK: 'ok',
  CREATED: 'created',
  QUEUED: 'queued',
  INVALID_CODE: 'invalid-code',
  INVALID_ACTION: 'invalid-action',
  EMPTY_CODE: 'empty-code',
  NOT_FOUND: 'not-found',
  INACTIVE: 'inactive',
  DUPLICATE: 'duplicate',
  LOCKED: 'locked',
  OFFLINE_UNKNOWN: 'offline-unknown',
  NOT_CONFIGURED: 'not-configured',
  SAVE_FAILED: 'save-failed',
  /** A-027: el servidor respondió sin cuota; queda guardado y pendiente. */
  SERVER_BUSY: 'server-busy',
  /** 1.0.1: la hora del dispositivo no es fiable; NO se escribió nada. */
  CLOCK_BLOCKED: 'clock-blocked',
});

/** Espera máxima (ms) a la confirmación del servidor con conexión (A-027). */
export const SERVER_CONFIRM_WAIT_MS = 2500;

/** Dependencias por defecto (producción). */
const defaultDeps = {
  getPersonByCode,
  createLog,
  now: () => Date.now(),
  isOnline,
  findInIndex,
  hasLocalIndex,
  /** Se usa en el reintento manual de un rechazado (A-012). */
  logExistsOnServer,
  retryLog,
  /**
   * Estado del reloj ANTES de escribir (1.0.1). Devuelve
   * `{state, blocked, offsetMs, message}`. Si está bloqueado no se escribe ni
   * se encola nada.
   */
  clockStatus: () => clockStatus(),
};

let deps = { ...defaultDeps };

/**
 * Sustituye las dependencias (solo para pruebas).
 * @param {Partial<typeof defaultDeps>} overrides
 */
export function __setDependencies(overrides = {}) {
  deps = { ...defaultDeps, ...overrides };
}

/** Restaura dependencias de producción y limpia el estado en memoria. */
export function __reset() {
  deps = { ...defaultDeps };
}

function result(code, ok, extra = {}) {
  return { ok, code, ...extra };
}

/* ---------------------------- Control de intentos ---------------------------- */

/** Segundos restantes de bloqueo (0 si no hay bloqueo activo). */
export function lockoutRemainingSeconds() {
  return readLockoutRemaining(deps.now());
}

/** Registra un intento fallido; devuelve los segundos de bloqueo (0 si sigue libre). */
export function registerFailedAttempt() {
  return incrementFailedAttempt(deps.now());
}

/** Intentos fallidos acumulados (persistidos entre recargas). */
export function failedAttemptsCount() {
  return readFailedAttempts(deps.now());
}

/** Limpia intentos y bloqueo tras un registro correcto. */
export function clearAttempts() {
  clearFailedAttempts();
}

/* ------------------------------ Anti-duplicado ------------------------------ */

/**
 * Indica si ya se registró la misma acción para la misma persona dentro de
 * la ventana configurada. Funciona igual con y sin conexión:
 *  1. marcas persistentes en localStorage (sobreviven al F5),
 *  2. registros ya cargados en memoria desde Firestore.
 */
export function isDuplicate(personId, actionId, now = deps.now()) {
  if (hasRecentCheck(personId, actionId, now)) return true;

  return state.logs.some((log) => (
    log.personId === personId
    && log.action === actionId
    && secondsBetween(log.clientTs, now) < MANUAL_ENTRY.duplicateWindowSeconds
  ));
}

/** Marca un check como recién registrado (persistente). */
function rememberCheck(personId, actionId, at) {
  persistCheck(personId, actionId, at);
}

/* -------------------------------- Validación -------------------------------- */

/**
 * Resuelve una persona con red o sin ella.
 * @param {string} code código normalizado
 * @returns {Promise<{person?: object, source?: string, code?: string}>}
 */
async function resolvePerson(code) {
  const online = deps.isOnline();

  if (online) {
    const person = await deps.getPersonByCode(code);
    if (person) return { person, source: 'network' };
    // Si el servidor no la tiene, se descarta cualquier copia local.
    return { code: RESULT.NOT_FOUND };
  }

  // Sin red: se usa el índice mínimo guardado en el dispositivo.
  const local = deps.findInIndex(code);
  if (local) return { person: local, source: 'index' };

  // Sin red y sin índice: no se puede verificar ni inventar un registro.
  return { code: deps.hasLocalIndex() ? RESULT.OFFLINE_UNKNOWN : RESULT.NOT_CONFIGURED };
}

/**
 * Valida un código SIN registrar nada (paso previo a la confirmación).
 * @param {string} rawCode
 */
export async function validarCodigo(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return result(RESULT.EMPTY_CODE, false);
  if (!isValidCode(code)) return result(RESULT.INVALID_CODE, false);

  const remaining = lockoutRemainingSeconds();
  if (remaining > 0) return result(RESULT.LOCKED, false, { seconds: remaining });

  let resolved;
  try {
    resolved = await resolvePerson(code);
  } catch {
    // Fallo al consultar (por ejemplo, caída de red a mitad de la petición).
    const local = deps.findInIndex(code);
    resolved = local
      ? { person: local, source: 'index' }
      : { code: deps.hasLocalIndex() ? RESULT.OFFLINE_UNKNOWN : RESULT.NOT_CONFIGURED };
  }

  if (!resolved.person) {
    if (resolved.code === RESULT.NOT_FOUND) {
      const lockout = registerFailedAttempt();
      return result(lockout > 0 ? RESULT.LOCKED : RESULT.NOT_FOUND, false, { seconds: lockout });
    }
    // Problemas de verificación (sin red) no cuentan como intento fallido.
    return result(resolved.code, false);
  }

  if (resolved.person.active === false) {
    return result(RESULT.INACTIVE, false, { person: resolved.person });
  }

  return result(RESULT.OK, true, { person: resolved.person, source: resolved.source });
}



/**
 * Reintenta el envío de un registro RECHAZADO (A-012).
 *
 * Reglas del reintento:
 *  1. Solo con red y solo para rechazos reintentables (cuota, conexión o
 *     «no confirmado»); un rechazo de las reglas no se resuelve reintentando.
 *  2. Se comprueba en el SERVIDOR (`logExistsOnServer`) que el documento no
 *     existe: si ya llegó (por ejemplo, la confirmación se perdió), se marca
 *     como sincronizado y no se reescribe nada.
 *  3. Se reenvía con el MISMO id, así que es idempotente.
 *
 * @param {string} logId id del registro (UUID)
 * @param {{retryLog?: Function, logExistsOnServer?: Function, readLedger?: Function}} [overrides]
 * @returns {Promise<{ok: boolean, code: string, alreadySynced?: boolean}>}
 */
export async function reintentarRechazado(logId, overrides = {}) {
  const entry = (overrides.readLedger ? overrides.readLedger() : readLedger()).find((item) => item.id === logId);
  if (!entry) return result(RESULT.NOT_FOUND, false);
  if (entry.state !== SEND_STATE.REJECTED) return result(RESULT.SAVE_FAILED, false);
  if (!canRetry(entry)) {
    // Rechazo definitivo (reglas): no se reintenta desde aquí.
    return result(RESULT.SAVE_FAILED, false);
  }
  if (!deps.isOnline()) {
    return result(RESULT.QUEUED, false);
  }

  const existsOnServer = overrides.logExistsOnServer ?? deps.logExistsOnServer;
  const resend = overrides.retryLog ?? deps.retryLog;

  let exists;
  try {
    exists = await existsOnServer(logId);
  } catch {
    // Sin red o sin permiso de lectura: se deja como está para otro momento.
    return result(RESULT.SAVE_FAILED, false);
  }
  if (exists) {
    markSynced(logId);
    return result(RESULT.OK, true, { alreadySynced: true });
  }

  markRetrying(logId);
  try {
    await resend(logId, {
      personId: entry.personId,
      personName: entry.personName,
      personRole: entry.personRole ?? '',
      action: entry.action,
      origin: entry.origin,
      clientTs: entry.clientTs,
      dayKey: entry.dayKey ?? dayKeyOf(entry.clientTs),
      deviceId: entry.deviceId,
    });
    markSynced(logId);
    return result(RESULT.OK, true);
  } catch (error) {
    markRejected(logId, error?.code ?? 'unknown');
    return result(RESULT.SAVE_FAILED, false, { error });
  }
}

/**
 * Registra un check de asistencia. ÚNICA ruta de escritura del kiosco.
 *
 * Confirma al usuario SIN esperar al servidor y deja la sincronización a
 * Firestore. El estado final del envío (sincronizado o rechazado) se anota
 * en el registro local de la interfaz.
 *
 * @param {{code?: string, action: string, origin?: 'qr'|'manual', person?: object}} input
 * @returns {Promise<{ok:boolean, code:string, person?:object, action?:object, logId?:string, queued?:boolean}>}
 */
export async function registrarAsistencia({ code = '', action, origin = ORIGINS.QR, person = null }) {
  if (!ACTIONS[action]) return result(RESULT.INVALID_ACTION, false);

  // 1.0.1: con la hora del dispositivo desfasada más de 2 minutos NO se escribe
  // ni se encola nada. Es la primera comprobación: ni siquiera se valida el
  // código (no hay efecto alguno en el servidor ni en la cola local).
  const reloj = deps.clockStatus();
  if (reloj?.blocked) {
    return result(RESULT.CLOCK_BLOCKED, false, { clock: reloj });
  }

  const remaining = lockoutRemainingSeconds();
  if (remaining > 0) return result(RESULT.LOCKED, false, { seconds: remaining });

  const validation = person ? result(RESULT.OK, true, { person }) : await validarCodigo(code);
  if (!validation.ok) return validation;

  const target = validation.person;
  const now = deps.now();

  if (isDuplicate(target.id, action, now)) {
    return result(RESULT.DUPLICATE, false, { person: target });
  }

  // Segunda barrera: entre la validación y la escritura pudo cambiar el reloj
  // (o llegar una medición nueva). Se vuelve a mirar antes de crear nada.
  const relojFinal = deps.clockStatus();
  if (relojFinal?.blocked) {
    return result(RESULT.CLOCK_BLOCKED, false, { person: target, clock: relojFinal });
  }

  const logId = createUuid();
  const clientTs = now;
  const log = {
    id: logId,
    personId: target.id,
    personName: target.name,
    personRole: target.role ?? '',
    action,
    origin,
    clientTs,
    dayKey: dayKeyOf(clientTs),
    deviceId: state.deviceId,
    syncStatus: SYNC_STATUS.SYNCED,
    // Zona horaria con la que se calculó dayKey (trazabilidad histórica).
    tz: TIME_ZONE,
  };

  const online = deps.isOnline();

  // Se anota el envío y se marca el anti-duplicado ANTES de escribir, para
  // que un doble toque en la misma pantalla no genere dos registros.
  addEntry({
    id: logId,
    personId: log.personId,
    personName: log.personName,
    action,
    origin,
    clientTs,
    deviceId: log.deviceId,
    state: SEND_STATE.PENDING,
    // 1.0.1: señal SOLO local (cola y diagnóstico). `log` no la lleva, así que
    // el documento de Firestore sigue teniendo exactamente los mismos campos.
    clockUnverified: relojFinal?.state === 'unverified',
  });
  rememberCheck(target.id, action, now);
  clearAttempts();

  let created;
  try {
    created = await deps.createLog(log);
  } catch (error) {
    // Fallo inmediato al encolar el documento (no debería ocurrir con la
    // caché persistente activa): se informa y queda visible como rechazado.
    markRejected(logId, error?.code ?? 'enqueue-failed');
    return result(RESULT.SAVE_FAILED, false, { person: target, logId, error });
  }

  // La confirmación del servidor se observa aparte: nunca bloquea la interfaz.
  let serverSettled = null;
  Promise.resolve(created?.promise ?? created)
    .then(() => {
      serverSettled = { ok: true };
      markSynced(logId);
    })
    .catch((error) => {
      serverSettled = { ok: false, code: error?.code ?? 'unknown' };
      markRejected(logId, error?.code ?? 'unknown');
    });

  // A-027: con conexión, se espera un instante a la confirmación del servidor.
  // Si responde «sin cuota» (resource-exhausted) la interfaz NO debe decir
  // «Registrado» como si todo estuviera sincronizado: el registro está
  // guardado en el dispositivo y pendiente de enviar.
  if (online) {
    await Promise.race([
      Promise.resolve(created?.promise ?? created).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, SERVER_CONFIRM_WAIT_MS)),
    ]);
    if (serverSettled && !serverSettled.ok && serverSettled.code === 'resource-exhausted') {
      return result(RESULT.SERVER_BUSY, true, {
        person: target,
        action: ACTIONS[action],
        logId,
        queued: true,
        errorCode: serverSettled.code,
      });
    }
  }

  return result(online ? RESULT.CREATED : RESULT.QUEUED, true, {
    person: target,
    action: ACTIONS[action],
    logId,
    queued: !online,
  });
}
