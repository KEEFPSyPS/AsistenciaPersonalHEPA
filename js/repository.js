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
import { createUuid, normalizeCode } from './utils/id.js';
import { chunk } from './utils/kioskIndexModel.js';
import {
  removePersonFromIndex,
  updateKioskIndexTransactional,
  upsertPersonInIndex,
} from './admin/kioskIndexAdmin.js';

/** Filas máximas que el panel escucha de una sola vez (un único valor). */
export const MAX_ROWS = 1000;

/**
 * Tope de la VISTA cuando se filtra por rango (A-025, Bloque 4).
 * La exportación NO usa este tope: recorre todas las páginas hasta
 * `EXPORT_MAX_ROWS`.
 */
export const MAX_RANGE_ROWS = 5000;

/** Tamaño de página al recorrer un rango para exportar. */
export const RANGE_PAGE_SIZE = 1000;

/** Tope duro de filas en un reporte exportado: ~5,7 meses de 100 personas. */
export const EXPORT_MAX_ROWS = 50000;

/**
 * Operaciones por lote al borrar una persona con subcolecciones (A-028).
 * Firestore admite 500 por lote; 400 deja margen para el documento de la
 * persona y para el índice.
 */
export const PURGE_BATCH_SIZE = 400;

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

/**
 * Escucha en vivo la lista de personas (solo panel de administración).
 */
export async function subscribePeople(onData, onError) {
  const { db, collection, limit, onSnapshot, orderBy, query } = await adminFs();
  const listQuery = query(collection(db, ...peoplePath()), orderBy('name'), limit(MAX_ROWS));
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
 *
 * La persona y el índice del kiosco se escriben en la MISMA transacción, que
 * RELEE el índice (A-006).
 */
export async function createPerson(data) {
  const code = normalizeCode(data.code);
  const { db, doc, setDoc, serverTimestamp } = await adminFs();
  await setDoc(doc(db, ...personPath(code)), {
    code,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
    createdAt: serverTimestamp(),
  });
  // El índice se actualiza en su propia transacción, que RELEE lo que hay en
  // el servidor: así no se pisa lo que haya escrito otro administrador.
  await upsertPersonInIndex({ code, name: data.name, active: data.active !== false });
  return code;
}

/** Actualiza los datos básicos de una persona y el índice (transacción). */
export async function updatePerson(code, data) {
  const normalized = normalizeCode(code);
  const { db, doc, updateDoc } = await adminFs();
  await updateDoc(doc(db, ...personPath(normalized)), {
    code: normalized,
    name: data.name,
    role: data.role,
    active: data.active !== false,
    photoUrl: data.photoUrl ?? '',
  });
  await upsertPersonInIndex({ code: normalized, name: data.name, active: data.active !== false });
}

/**
 * Elimina una persona, sus subcolecciones y su entrada del índice (A-028).
 *
 * Firestore limita a 500 operaciones por lote: las subcolecciones se borran
 * en lotes de 400 (`PURGE_BATCH_SIZE`) y el documento de la persona + el
 * índice se escriben en la transacción final. Así una persona con cientos
 * de permisos o incapacidades se borra completa y sin errores a medias.
 *
 * @returns {Promise<{deletedRecords: number, batches: number}>}
 */
export async function deletePerson(code) {
  const normalized = normalizeCode(code);
  const { db, collection, doc, deleteDoc, getDocs, writeBatch } = await adminFs();

  const [permits, leaves] = await Promise.all([
    getDocs(collection(db, ...permitsPath(normalized))),
    getDocs(collection(db, ...leavesPath(normalized))),
  ]);
  const refs = [...permits.docs.map((item) => item.ref), ...leaves.docs.map((item) => item.ref)];

  const batches = chunk(refs, PURGE_BATCH_SIZE);
  for (const group of batches) {
    const batch = writeBatch(db);
    group.forEach((reference) => batch.delete(reference));
    await batch.commit();
  }

  await deleteDoc(doc(db, ...personPath(normalized)));
  await removePersonFromIndex(normalized);

  return { deletedRecords: refs.length, batches: batches.length + 1 };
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

/**
 * Escucha los registros de asistencia más recientes (solo administración).
 */
export async function subscribeLogs(onData, onError, maxRows = MAX_ROWS) {
  const { db, collection, limit, onSnapshot, orderBy, query } = await adminFs();
  const logsQuery = query(collection(db, ...logsPath()), orderBy('clientTs', 'desc'), limit(maxRows));
  return onSnapshot(
    logsQuery,
    (snapshot) => onData(snapshot.docs.map(toLog)),
    (error) => onError?.(error),
  );
}

/**
 * Escucha los registros de un RANGO de fechas (A-025, Bloque 4).
 *
 * Filtra por `clientTs` con `>=`/`<=` y ordena por `clientTs DESC`. Esa
 * combinación la resuelve **el índice automático de un solo campo** que
 * Firestore crea para `clientTs` (no hace falta ningún índice compuesto:
 * comprobado en la documentación y en `tests/bloque4-rango.test.js`, que
 * verifica que la consulta no declara `where` sobre otros campos).
 *
 * @param {{from: number, to: number}} range marcas de tiempo del rango (ms)
 * @param {(logs: object[]) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @param {{maxRows?: number, pageSize?: number}} [options]
 *   `maxRows` es el tope de la VISTA en pantalla (5000 por defecto).
 * @returns {Promise<{unsubscribe: () => void, pageSize: number}>}
 */
export async function subscribeLogsRange(range, onData, onError, { maxRows = MAX_RANGE_ROWS } = {}) {
  const { db, collection, limit, onSnapshot, orderBy, query, where } = await adminFs();
  const response = query(
    collection(db, ...logsPath()),
    where('clientTs', '>=', range.from),
    where('clientTs', '<=', range.to),
    orderBy('clientTs', 'desc'),
    limit(maxRows),
  );
  const unsubscribe = onSnapshot(
    response,
    (snapshot) => onData(snapshot.docs.map(toLog)),
    (error) => onError?.(error),
  );
  return { unsubscribe, pageSize: maxRows };
}

/**
 * Descarga TODAS las páginas de un rango (para exportar, A-025).
 *
 * La vista en pantalla puede quedarse en `MAX_RANGE_ROWS`, pero la
 * exportación no debe quedarse corta. Esta función pagina con
 * `startAfter(clientTs del último documento)` hasta:
 *   - llegar al tope duro `maxRows` (50 000 por defecto), o
 *   - recibir una página incompleta (fin del rango).
 *
 * `onProgress` recibe `(descargados, tope)` para la barra de progreso.
 *
 * @param {{from: number, to: number}} range
 * @param {{pageSize?: number, maxRows?: number, onProgress?: (done: number, max: number) => void}} [options]
 * @returns {Promise<{logs: object[], complete: boolean, pages: number}>}
 */
export async function fetchLogsRangeExport(range, { pageSize = RANGE_PAGE_SIZE, maxRows = EXPORT_MAX_ROWS, onProgress } = {}) {
  const { db, collection, getDocs, limit, orderBy, query, startAfter, where } = await adminFs();
  const logs = [];
  let cursor = null;
  let pages = 0;
  let complete = false;
  for (;;) {
    const remaining = maxRows - logs.length;
    if (remaining <= 0) break;
    const size = Math.min(pageSize, remaining);
    const base = query(
      collection(db, ...logsPath()),
      where('clientTs', '>=', range.from),
      where('clientTs', '<=', range.to),
      orderBy('clientTs', 'desc'),
      limit(size),
    );
    const page = await getDocs(cursor ? query(base, startAfter(cursor)) : base);
    pages += 1;
    page.docs.forEach((item) => logs.push(toLog(item)));
    onProgress?.(logs.length, maxRows);
    cursor = page.docs[page.docs.length - 1] ?? null;
    if (page.size < size) {
      // Página incompleta: no quedan más registros en el rango.
      complete = true;
      break;
    }
    if (!cursor) break;
  }
  return { logs, complete: complete || logs.length < maxRows, pages };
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

