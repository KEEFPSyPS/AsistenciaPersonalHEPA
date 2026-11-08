/**
 * Capa de acceso a datos (Firestore).
 *
 * Todas las rutas vienen de `paths.js`; este módulo no conoce nombres de
 * colección. Aquí se normalizan los documentos para que la interfaz trabaje
 * siempre con el mismo modelo:
 *
 *   persona  → { id, code, name, role, active, photoUrl, createdAt }
 *   registro → { id, personId, personName, personRole, action, origin,
 *                ts, clientTs, dayKey, deviceId, syncStatus }
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, isOnline } from './firebase.js';
import {
  auditPath,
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

/** Convierte un documento de Firestore al modelo de persona. */
function toPerson(snapshot) {
  const data = snapshot.data() ?? {};
  return {
    id: snapshot.id,
    code: String(data.code ?? data.id ?? '').toUpperCase(),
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

/** Escucha en vivo la lista de personas, ordenada por nombre. */
export function subscribePeople(onData, onError) {
  const listQuery = query(collection(db, ...peoplePath()), orderBy('name'), limit(1000));
  return onSnapshot(
    listQuery,
    (snapshot) => onData(snapshot.docs.map(toPerson)),
    (error) => onError?.(error),
  );
}

/** Busca una persona por su código (lectura única; se usa en el registro manual). */
export async function findPersonByCode(code) {
  const snapshot = await getDocs(query(collection(db, ...peoplePath()), limit(1000)));
  const normalized = String(code ?? '').toUpperCase();
  const found = snapshot.docs.find((item) => {
    const data = item.data() ?? {};
    return String(data.code ?? data.id ?? '').toUpperCase() === normalized;
  });
  return found ? toPerson(found) : null;
}

/** Crea una persona. */
export async function createPerson(data) {
  const created = await addDoc(collection(db, ...peoplePath()), {
    code: data.code,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
    createdAt: serverTimestamp(),
  });
  return created.id;
}

/** Actualiza los datos básicos de una persona. */
export async function updatePerson(personId, data) {
  await updateDoc(doc(db, ...personPath(personId)), {
    code: data.code,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
  });
}

/** Elimina una persona junto con sus permisos e incapacidades (en un lote). */
export async function deletePerson(personId) {
  const [permits, leaves] = await Promise.all([
    getDocs(collection(db, ...permitsPath(personId))),
    getDocs(collection(db, ...leavesPath(personId))),
  ]);
  const batch = writeBatch(db);
  permits.docs.forEach((item) => batch.delete(item.ref));
  leaves.docs.forEach((item) => batch.delete(item.ref));
  batch.delete(doc(db, ...personPath(personId)));
  await batch.commit();
}

/* --------------------------- Permisos / incapacidades --------------------------- */

function subscribeSubcollection(pathArray, type, dateField, onData, onError) {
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
export function subscribePermits(personId, onData, onError) {
  return subscribeSubcollection(permitsPath(personId), 'permiso', 'fecha', onData, onError);
}

/** Escucha las incapacidades de una persona. */
export function subscribeLeaves(personId, onData, onError) {
  return subscribeSubcollection(leavesPath(personId), 'incapacidad', 'inicio', onData, onError);
}

/** Crea un permiso en la subcolección de la persona. */
export async function createPermit(personId, data) {
  return addDoc(collection(db, ...permitsPath(personId)), {
    motivo: data.motivo,
    fecha: data.fecha,
    createdAt: serverTimestamp(),
  });
}

/** Crea una incapacidad en la subcolección de la persona. */
export async function createLeave(personId, data) {
  return addDoc(collection(db, ...leavesPath(personId)), {
    tipo: data.tipo,
    inicio: data.inicio,
    fin: data.fin,
    createdAt: serverTimestamp(),
  });
}

/** Elimina un permiso por id de documento (nunca por índice). */
export async function deletePermit(personId, permitId) {
  await deleteDoc(doc(db, ...permitPath(personId, permitId)));
}

/** Elimina una incapacidad por id de documento (nunca por índice). */
export async function deleteLeave(personId, leaveId) {
  await deleteDoc(doc(db, ...leavePath(personId, leaveId)));
}

/* ------------------------------ Asistencias ------------------------------ */

/** Escucha los registros de asistencia más recientes. */
export function subscribeLogs(onData, onError, maxRows = 1000) {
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
  await deleteDoc(doc(db, ...logPath(logId)));
}

/* -------------------------------- Auditoría -------------------------------- */

/** Escribe una entrada en la bitácora de auditoría. */
export async function writeAudit(entry) {
  await setDoc(doc(collection(db, ...auditPath())), {
    ...entry,
    ts: serverTimestamp(),
    clientTs: Date.now(),
  });
}
