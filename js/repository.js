/**
 * Capa de acceso a datos (Firestore).
 *
 * Todas las rutas vienen de `paths.js`; este módulo no conoce nombres de
 * colección. Los documentos se normalizan para que la interfaz trabaje
 * siempre con el mismo modelo:
 *
 *   persona  → { id, code, name, role, active, photoUrl, createdAt }
 *   registro → { id, personId, personName, personRole, action, origin,
 *                ts, clientTs, dayKey, deviceId, syncStatus }
 *
 * Importante para la seguridad del kiosco: `getPersonByCode()` hace una
 * lectura de UN documento (`getDoc`) y nunca consulta la colección, de modo
 * que las reglas de la Fase 5 puedan negar `list` al rol kiosco.
 */
import { getAdminFirebase, getKioskFirebase, isOnline } from './firebase.js';
import {
  auditPath,
  kioskIndexPath,
  leavePath,
  leavesPath,
  logPath,
  logsPath,
  permitPath,
  permitsPath,
  peoplePath,
  personPath,
} from './paths.js';
import { SYNC_STATUS } from './config.js';
import { dayKeyOf } from './utils/format.js';
import { createUuid, getPersonShortName, normalizeCode } from './utils/id.js';

/**
 * Firestore del KIOSCO y sus helpers (para escribir asistencias y leer
 * personas por código). El kiosco usa la app con caché persistente.
 */
async function fs() {
  const [{ db }, module] = await Promise.all([getKioskFirebase(), import('firebase/firestore')]);
  return { db, ...module };
}

/**
 * Firestore de ADMINISTRACIÓN (lecturas de panel, gestión de personas,
 * correcciones y auditoría). Instancia separada con caché en memoria.
 */
async function adminFs() {
  const [{ db }, module] = await Promise.all([getAdminFirebase(), import('firebase/firestore')]);
  return { db, ...module };
}

/** Convierte un documento de Firestore al modelo de persona. */
function toPerson(snapshot) {
  const data = snapshot.data() ?? {};
  return {
    id: snapshot.id,
    code: String(data.code ?? snapshot.id ?? '').toUpperCase(),
    name: String(data.name ?? ''),
    role: String(data.role ?? ''),
    active: data.active !== false,
    photoUrl: String(data.photoUrl ?? ''),
    createdAt: data.createdAt ?? null,
  };
}

/** Convierte un documento de Firestore al modelo de registro. */
function toLog(snapshot) {
  const data = snapshot.data() ?? {};
  const reference = data.clientTs ?? data.timestamp ?? data.ts ?? null;
  return {
    id: snapshot.id,
    personId: String(data.personId ?? data.employeeId ?? ''),
    personName: String(data.personName ?? data.employeeName ?? ''),
    personRole: String(data.personRole ?? data.employeeRole ?? ''),
    action: String(data.action ?? ''),
    origin: data.origin === 'manual' ? 'manual' : 'qr',
    ts: data.ts ?? null,
    clientTs: typeof reference === 'number' ? reference : null,
    dayKey: String(data.dayKey ?? dayKeyOf(reference)),
    deviceId: String(data.deviceId ?? ''),
    syncStatus: data.syncStatus ?? SYNC_STATUS.SYNCED,
  };
}

/* ------------------------------- Personas ------------------------------- */

/** Escucha en vivo la lista de personas (solo panel de administración). */
export async function subscribePeople(onData, onError) {
  const { db, collection, limit, onSnapshot, orderBy, query } = await adminFs();
  const listQuery = query(collection(db, ...peoplePath()), orderBy('name'), limit(1000));
  return onSnapshot(
    listQuery,
    (snapshot) => onData(snapshot.docs.map(toPerson)),
    (error) => onError?.(error),
  );
}

/**
 * Busca una persona por su código con UNA lectura de documento.
 * No requiere permiso de `list`: es la ruta que usa el kiosco.
 * @param {string} code código ya normalizado
 * @returns {Promise<object|null>}
 */
export async function getPersonByCode(code) {
  const normalized = normalizeCode(code);
  if (!normalized) return null;
  const { db, doc, getDoc } = await fs();
  const snapshot = await getDoc(doc(db, ...personPath(normalized)));
  return snapshot.exists() ? toPerson(snapshot) : null;
}

/**
 * Escribe el índice mínimo del kiosco dentro de un lote existente.
 * Se llama en la MISMA operación que el cambio de persona para que el
 * kiosco pueda validar códigos sin conexión.
 * @param {object} batch lote de Firestore ya abierto
 * @param {Array<{code:string,name:string,active:boolean}>} people personas ya actualizadas
 */
function queueKioskIndex(batch, helpers, people) {
  const { db, doc, serverTimestamp } = helpers;
  batch.set(doc(db, ...kioskIndexPath()), {
    updatedAt: serverTimestamp(),
    people,
  });
}

/** Convierte una persona al formato mínimo del índice. */
function toIndexEntry(person) {
  return {
    code: normalizeCode(person.code ?? person.id ?? ''),
    name: getPersonShortName(person.name ?? ''),
    active: person.active !== false,
  };
}

/**
 * Crea una persona. El id del documento es el código normalizado, por lo
 * que un código repetido actualiza el documento existente en lugar de
 * duplicarlo (la validación de duplicados se hace antes en la interfaz).
 *
 * En la misma operación se actualiza `settings/kiosk_index` con la persona
 * añadida, para que el kiosco pueda validarla sin conexión.
 */
export async function createPerson(data) {
  const code = normalizeCode(data.code);
  const helpers = await adminFs();
  const { db, doc, serverTimestamp, writeBatch } = helpers;
  const personRef = doc(db, ...personPath(code));
  const batch = writeBatch(db);
  batch.set(personRef, {
    code,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
    createdAt: serverTimestamp(),
  });
  const index = (await readKioskIndex())?.people ?? [];
  const nextIndex = [...index.filter((entry) => entry.code !== code), toIndexEntry({
    code,
    name: data.name,
    active: data.active !== false,
  })];
  queueKioskIndex(batch, helpers, nextIndex);
  await batch.commit();
  return code;
}

/** Actualiza los datos básicos de una persona y el índice del kiosco. */
export async function updatePerson(code, data) {
  const normalized = normalizeCode(code);
  const helpers = await adminFs();
  const { db, doc, writeBatch } = helpers;
  const batch = writeBatch(db);
  batch.update(doc(db, ...personPath(normalized)), {
    code: normalized,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
  });
  const index = (await readKioskIndex())?.people ?? [];
  const nextIndex = [...index.filter((entry) => entry.code !== normalized), toIndexEntry({
    code: normalized,
    name: data.name,
    active: data.active !== false,
  })];
  queueKioskIndex(batch, helpers, nextIndex);
  await batch.commit();
}

/**
 * Elimina una persona junto con sus permisos e incapacidades, y la quita
 * del índice del kiosco en la misma operación.
 */
export async function deletePerson(code) {
  const normalized = normalizeCode(code);
  const helpers = await adminFs();
  const { db, collection, doc, getDocs, writeBatch } = helpers;
  const [permits, leaves] = await Promise.all([
    getDocs(collection(db, ...permitsPath(normalized))),
    getDocs(collection(db, ...leavesPath(normalized))),
  ]);
  const batch = writeBatch(db);
  permits.docs.forEach((item) => batch.delete(item.ref));
  leaves.docs.forEach((item) => batch.delete(item.ref));
  batch.delete(doc(db, ...personPath(normalized)));
  const index = (await readKioskIndex())?.people ?? [];
  queueKioskIndex(batch, helpers, index.filter((entry) => entry.code !== normalized));
  await batch.commit();
}

/* --------------------------- Permisos / incapacidades --------------------------- */

async function subscribeSubcollection(pathArray, type, dateField, onData, onError) {
  const { db, collection, onSnapshot } = await adminFs();
  return onSnapshot(
    collection(db, ...pathArray),
    (snapshot) => {
      const items = snapshot.docs.map((item) => ({ ...item.data(), id: item.id, type }));
      items.sort((a, b) => String(b[dateField] ?? '').localeCompare(String(a[dateField] ?? '')));
      onData(items);
    },
    (error) => onError?.(error),
  );
}

/** Escucha los permisos de una persona. */
export function subscribePermits(code, onData, onError) {
  return subscribeSubcollection(permitsPath(normalizeCode(code)), 'permiso', 'fecha', onData, onError);
}

/** Escucha las incapacidades de una persona. */
export function subscribeLeaves(code, onData, onError) {
  return subscribeSubcollection(leavesPath(normalizeCode(code)), 'incapacidad', 'inicio', onData, onError);
}

/** Crea un permiso en la subcolección de la persona. */
export async function createPermit(code, data) {
  const { db, addDoc, collection, serverTimestamp } = await adminFs();
  return addDoc(collection(db, ...permitsPath(normalizeCode(code))), {
    motivo: data.motivo,
    fecha: data.fecha,
    createdAt: serverTimestamp(),
  });
}

/** Crea una incapacidad en la subcolección de la persona. */
export async function createLeave(code, data) {
  const { db, addDoc, collection, serverTimestamp } = await adminFs();
  return addDoc(collection(db, ...leavesPath(normalizeCode(code))), {
    tipo: data.tipo,
    inicio: data.inicio,
    fin: data.fin,
    createdAt: serverTimestamp(),
  });
}

/** Elimina un permiso por id de documento (nunca por índice). */
export async function deletePermit(code, permitId) {
  const { db, deleteDoc, doc } = await adminFs();
  await deleteDoc(doc(db, ...permitPath(normalizeCode(code), permitId)));
}

/** Elimina una incapacidad por id de documento (nunca por índice). */
export async function deleteLeave(code, leaveId) {
  const { db, deleteDoc, doc } = await adminFs();
  await deleteDoc(doc(db, ...leavePath(normalizeCode(code), leaveId)));
}

/* ------------------------------ Asistencias ------------------------------ */

/** Escucha los registros de asistencia más recientes (solo administración). */
export async function subscribeLogs(onData, onError, maxRows = 1000) {
  const { db, collection, limit, onSnapshot, orderBy, query } = await adminFs();
  const logsQuery = query(collection(db, ...logsPath()), orderBy('clientTs', 'desc'), limit(maxRows));
  return onSnapshot(
    logsQuery,
    (snapshot) => onData(snapshot.docs.map(toLog)),
    (error) => onError?.(error),
  );
}

/**
 * Crea un registro de asistencia con el modelo aprobado.
 *
 * El id del documento es un UUID generado en el cliente, por lo que la
 * escritura es IDEMPOTENTE: si un reintento usa el mismo id, sobrescribe el
 * mismo documento y nunca crea un duplicado.
 *
 * Devuelve la promesa de `setDoc`: se resuelve cuando el SERVIDOR confirma
 * la escritura y se rechaza con el código del error (por ejemplo
 * `permission-denied`) si la rechaza. La interfaz NO espera esta promesa
 * para confirmar al usuario, pero la usa para marcar el envío como
 * sincronizado o rechazado.
 *
 * @returns {Promise<{id: string, promise: Promise<void>}>}
 */
export async function createLog(log) {
  const { db, doc, serverTimestamp, setDoc } = await fs();
  const id = log.id;
  const reference = doc(db, ...logPath(id));
  const promise = setDoc(reference, {
    personId: log.personId,
    personName: log.personName,
    personRole: log.personRole,
    action: log.action,
    origin: log.origin,
    clientTs: log.clientTs,
    dayKey: log.dayKey,
    deviceId: log.deviceId,
    ts: serverTimestamp(),
    syncStatus: SYNC_STATUS.SYNCED,
    createdBy: log.createdBy ?? 'kiosco',
  });
  return { id, promise };
}

/**
 * Comprueba en el SERVIDOR si un registro ya existe.
 * Se usa antes de un reintento manual para no duplicar ni sobrescribir.
 * @returns {Promise<boolean>}
 */
export async function logExistsOnServer(logId) {
  const { db, doc, getDocFromServer } = await fs();
  try {
    const snapshot = await getDocFromServer(doc(db, ...logPath(logId)));
    return snapshot.exists();
  } catch (error) {
    // Sin red o sin permiso de lectura: se propaga para que la interfaz avise.
    throw error;
  }
}

/**
 * Reintenta el envío de un registro rechazado usando el MISMO id.
 * Solo debe llamarse después de comprobar que no existe en el servidor.
 */
export async function retryLog(logId, log) {
  const { db, doc, serverTimestamp, setDoc } = await fs();
  await setDoc(doc(db, ...logPath(logId)), {
    personId: log.personId,
    personName: log.personName,
    personRole: log.personRole,
    action: log.action,
    origin: log.origin,
    clientTs: log.clientTs,
    dayKey: log.dayKey,
    deviceId: log.deviceId,
    ts: serverTimestamp(),
    syncStatus: SYNC_STATUS.SYNCED,
    createdBy: log.createdBy ?? 'kiosco',
  });
}

/**
 * Anula un registro de asistencia con MOTIVO (nunca lo borra).
 *
 * Los registros de asistencia son inmutables: la corrección se guarda en
 * `attendance_corrections` con el MISMO id del registro, de modo que solo
 * puede existir una anulación por asistencia. El panel muestra el registro
 * tachado con su motivo. Requiere rol admin (lo valida también la regla).
 *
 * @param {string} logId id del registro a anular (UUID)
 * @param {string} motivo motivo obligatorio (mínimo 5 caracteres)
 * @param {{uid: string}} actor usuario que anula
 */
export async function cancelLog(logId, motivo, actor) {
  const { db, doc, serverTimestamp, setDoc } = await adminFs();
  await setDoc(doc(db, 'attendance_corrections', logId), {
    logId,
    motivo,
    by: actor.uid,
    ts: serverTimestamp(),
  });
  return logId;
}

/** Escucha las anulaciones para pintar los registros tachados. */
export async function subscribeCorrections(onData, onError) {
  const { db, collection, onSnapshot } = await adminFs();
  return onSnapshot(
    collection(db, 'attendance_corrections'),
    (snapshot) => onData(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
    (error) => onError?.(error),
  );
}

/* ------------------------ Índice del kiosco (Fase 3) ------------------------ */

/**
 * Lee el índice mínimo del kiosco. La lectura queda lista desde ahora para
 * que la Fase 3 solo añada la caché local y la escritura desde el panel.
 */
export async function readKioskIndex() {
  const { db, doc, getDoc } = await fs();
  const snapshot = await getDoc(doc(db, ...kioskIndexPath()));
  return snapshot.exists() ? snapshot.data() : null;
}

/** Escribe el índice mínimo del kiosco (se usará desde el panel en Fase 3). */
export async function writeKioskIndex(people) {
  const { db, doc, serverTimestamp, setDoc } = await adminFs();
  await setDoc(doc(db, ...kioskIndexPath()), {
    updatedAt: serverTimestamp(),
    people,
  });
}

/* -------------------------------- Auditoría -------------------------------- */

/**
 * Escribe una entrada en la bitácora de auditoría (solo admin).
 *
 * Los valores sensibles NUNCA se guardan: solo el nombre de los campos que
 * cambiaron. El servidor valida `actorUid`, `actorEmail` y `ts`.
 *
 * @param {{action: string, targetPath?: string, changedFields?: string[]}} entry
 * @param {{uid: string, email: string}} actor
 */
export async function writeAudit(entry, actor) {
  const { db, doc, serverTimestamp, setDoc } = await adminFs();
  const auditId = createUuid();
  const changedFields = Array.isArray(entry.changedFields) ? entry.changedFields.slice(0, 20) : [];
  await setDoc(doc(db, 'audit_log', auditId), {
    actorUid: actor.uid,
    actorEmail: actor.email ?? '',
    action: entry.action,
    targetPath: entry.targetPath ?? '',
    changedFields,
    ts: serverTimestamp(),
  });
  return auditId;
}

