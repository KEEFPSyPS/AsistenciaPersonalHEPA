/**
 * Repositorio de ADMINISTRACIÓN del índice del kiosco (A-006).
 *
 * La versión anterior calculaba el índice con una lectura FUERA de la
 * transacción y lo escribía en el mismo lote que la persona. Si dos
 * administradores editaban casi a la vez, el segundo lote machacaba el índice
 * con la copia que había leído antes y el kiosco dejaba de reconocer a alguien
 * hasta el siguiente cambio.
 *
 * Ahora TODA escritura del índice pasa por `runTransaction`: se relee
 * `settings/kiosk_index` del servidor, se aplica el cambio sobre lo leído y se
 * escribe. El panel de administración siempre trabaja en línea, así que la
 * transacción no puede quedarse «pendiente» sin conexión.
 */
import { getAdminFirebase } from '../firebase.js';
import { kioskIndexPath, peoplePath } from '../paths.js';
import { chunk, toIndexEntry } from '../utils/kioskIndexModel.js';

/** Firestore de administración y sus helpers. */
async function adminHelpers() {
  const [{ db }, module] = await Promise.all([getAdminFirebase(), import('firebase/firestore')]);
  return { db, ...module };
}

/**
 * Aplica un cambio al índice dentro de una transacción que RELEE antes de
 * escribir.
 *
 * @param {(people: Array<object>) => Array<object>} mutate recibe el índice
 *   leído del servidor y devuelve el nuevo
 * @returns {Promise<Array<object>>} índice escrito
 */
export async function updateKioskIndexTransactional(mutate) {
  const { db, doc, runTransaction, serverTimestamp } = await adminHelpers();
  const reference = doc(db, ...kioskIndexPath());
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const current = snapshot.exists() && Array.isArray(snapshot.data()?.people) ? snapshot.data().people : [];
    const next = mutate(current);
    transaction.set(reference, { updatedAt: serverTimestamp(), people: next });
    return next;
  });
}

/** Añade o actualiza una persona en el índice (transacción). */
export function upsertPersonInIndex(person) {
  return updateKioskIndexTransactional((people) => {
    const entry = toIndexEntry(person);
    return [...people.filter((item) => item.code !== entry.code), entry];
  });
}

/** Quita una persona del índice (transacción). */
export function removePersonFromIndex(code) {
  return updateKioskIndexTransactional((people) => people.filter((item) => item.code !== code));
}

/**
 * Reconstruye el índice COMPLETO desde `employees` (botón «Reconstruir
 * índice», solo admin, A-006).
 *
 * Lee todas las personas por páginas (no depende de los listeners del panel,
 * que pueden venir de la caché) y escribe el índice con escrituras POR LOTES
 * de 400 personas, cada una con `merge`: el documento lleva delante el lote
 * actual, así el índice nunca pierde personas a medio reconstruir y no se
 * acerca al límite de 1 MiB por documento.
 *
 * @param {{onProgress?: (done: number, total: number) => void}} [options]
 * @returns {Promise<{people: number, batches: number}>}
 */
export async function rebuildKioskIndex({ onProgress } = {}) {
  const {
    db, collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, startAfter,
  } = await adminHelpers();
  const pageSize = 400;
  const base = query(collection(db, ...peoplePath()), orderBy('__name__'), limit(pageSize));
  const entries = [];
  let cursor = null;
  for (;;) {
    const page = await getDocs(cursor ? query(base, startAfter(cursor)) : base);
    if (page.empty) break;
    page.docs.forEach((item) => entries.push(toIndexEntry({ ...item.data(), id: item.id })));
    cursor = page.docs[page.docs.length - 1];
    if (page.size < pageSize) break;
  }

  const groups = entries.length > 0 ? chunk(entries, pageSize) : [[]];
  let written = 0;
  for (const group of groups) {
    const update = {
      // `updatedAt` solo en el PRIMER lote: es el sello del índice nuevo.
      ...(written === 0 ? { updatedAt: serverTimestamp() } : {}),
      people: entries.slice(0, written + group.length),
    };
    await setDoc(doc(db, ...kioskIndexPath()), update, { merge: true });
    written += group.length;
    onProgress?.(written, entries.length);
  }

  return { people: entries.length, batches: groups.length };
}
