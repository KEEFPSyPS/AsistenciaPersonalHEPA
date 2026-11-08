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
import { getFirebase, isOnline } from './firebase.js';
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
import { normalizeCode } from './utils/id.js';

/**
 * Obtiene Firestore y sus helpers en un solo lugar.
 * El SDK se carga de forma diferida la primera vez que se usa.
 */
async function fs() {
  const [{ db }, module] = await Promise.all([getFirebase(), import('firebase/firestore')]);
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
  const { db, collection, limit, onSnapshot, orderBy, query } = await fs();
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
 * Crea una persona. El id del documento es el código normalizado, por lo
 * que un código repetido actualiza el documento existente en lugar de
 * duplicarlo (la validación de duplicados se hace antes en la interfaz).
 */
export async function createPerson(data) {
  const code = normalizeCode(data.code);
  const { db, doc, serverTimestamp, setDoc } = await fs();
  await setDoc(doc(db, ...personPath(code)), {
    code,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
    createdAt: serverTimestamp(),
  });
  return code;
}

/** Actualiza los datos básicos de una persona. */
export async function updatePerson(code, data) {
  const normalized = normalizeCode(code);
  const { db, doc, updateDoc } = await fs();
  await updateDoc(doc(db, ...personPath(normalized)), {
    code: normalized,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
  });
}

/** Elimina una persona junto con sus permisos e incapacidades (en un lote). */
export async function deletePerson(code) {
  const normalized = normalizeCode(code);
  const { db, collection, doc, getDocs, writeBatch } = await fs();
  const [permits, leaves] = await Promise.all([
    getDocs(collection(db, ...permitsPath(normalized))),
    getDocs(collection(db, ...leavesPath(normalized))),
  ]);
  const batch = writeBatch(db);
  permits.docs.forEach((item) => batch.delete(item.ref));
  leaves.docs.forEach((item) => batch.delete(item.ref));
  batch.delete(doc(db, ...personPath(normalized)));
  await batch.commit();
}

/* --------------------------- Permisos / incapacidades --------------------------- */

async function subscribeSubcollection(pathArray, type, dateField, onData, onError) {
  const { db, collection, onSnapshot } = await fs();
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
  const { db, addDoc, collection, serverTimestamp } = await fs();
  return addDoc(collection(db, ...permitsPath(normalizeCode(code))), {
    motivo: data.motivo,
    fecha: data.fecha,
    createdAt: serverTimestamp(),
  });
}

/** Crea una incapacidad en la subcolección de la persona. */
export async function createLeave(code, data) {
  const { db, addDoc, collection, serverTimestamp } = await fs();
  return addDoc(collection(db, ...leavesPath(normalizeCode(code))), {
    tipo: data.tipo,
    inicio: data.inicio,
    fin: data.fin,
    createdAt: serverTimestamp(),
  });
}

/** Elimina un permiso por id de documento (nunca por índice). */
export async function deletePermit(code, permitId) {
  const { db, deleteDoc, doc } = await fs();
  await deleteDoc(doc(db, ...permitPath(normalizeCode(code), permitId)));
}

/** Elimina una incapacidad por id de documento (nunca por índice). */
export async function deleteLeave(code, leaveId) {
  const { db, deleteDoc, doc } = await fs();
  await deleteDoc(doc(db, ...leavePath(normalizeCode(code), leaveId)));
}

/* ------------------------------ Asistencias ------------------------------ */

/** Escucha los registros de asistencia más recientes (solo administración). */
export async function subscribeLogs(onData, onError, maxRows = 1000) {
  const { db, collection, limit, onSnapshot, orderBy, query } = await fs();
  const logsQuery = query(collection(db, ...logsPath()), orderBy('clientTs', 'desc'), limit(maxRows));
  return onSnapshot(
    logsQuery,
    (snapshot) => onData(snapshot.docs.map(toLog)),
    (error) => onError?.(error),
  );
}

/**
 * Crea un registro de asistencia con el modelo aprobado.
 * `clientTs` conserva la hora real del evento (clave para el modo offline),
 * `ts` es la marca del servidor y `syncStatus` indica si quedó pendiente.
 */
export async function createLog(log) {
  const { db, addDoc, collection, serverTimestamp } = await fs();
  const created = await addDoc(collection(db, ...logsPath()), {
    personId: log.personId,
    personName: log.personName,
    personRole: log.personRole,
    action: log.action,
    origin: log.origin,
    clientTs: log.clientTs,
    dayKey: log.dayKey,
    deviceId: log.deviceId,
    ts: serverTimestamp(),
    syncStatus: isOnline() ? SYNC_STATUS.SYNCED : SYNC_STATUS.PENDING,
    createdBy: log.createdBy ?? 'kiosco',
  });
  return created.id;
}

/** Elimina un registro (solo administración; en Fase 5 pasa a auditoría). */
export async function deleteLog(logId) {
  const { db, deleteDoc, doc } = await fs();
  await deleteDoc(doc(db, ...logPath(logId)));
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
  const { db, doc, serverTimestamp, setDoc } = await fs();
  await setDoc(doc(db, ...kioskIndexPath()), {
    updatedAt: serverTimestamp(),
    people,
  });
}

/* -------------------------------- Auditoría -------------------------------- */

/** Escribe una entrada en la bitácora de auditoría. */
export async function writeAudit(entry) {
  const { db, addDoc, collection, serverTimestamp } = await fs();
  await addDoc(collection(db, ...auditPath()), {
    ...entry,
    ts: serverTimestamp(),
    clientTs: Date.now(),
  });
}

