/**
 * Borrado de TODO lo local del dispositivo (A-008 / A-042).
 *
 * «Desvincular dispositivo» es la acción destructiva: la tablet puede cambiar
 * de sucursal o perderse. Debe quedar sin datos personales ni de sesión:
 *
 *   1. Claves `hepa.*` (índice del kiosco, cola, contadores, cámara, tema).
 *   2. Claves `hepaAdmin.*` y la sesión de administración de Firebase
 *      (`firebase:authUser:*`).
 *   3. Las bases de IndexedDB: el SDK de Auth (`firebaseLocalStorageDb`) y la
 *      caché persistente de Firestore (una base por proyecto).
 *   4. Las cachés del navegador con nombre `firebase-*` (recursos del SDK).
 *
 * La sesión del kiosco se cierra ANTES de borrar (signOut) para que no quede
 * un token utilizable en el equipo.
 */
import { STORAGE_KEYS } from '../config.js';
import { clearSubscriptions } from '../state.js';
import { clearLedger } from './ledger.js';
import { clearLocalIndex } from './kioskIndex.js';
import { resetCounters } from './counters.js';

/** Prefijos de `localStorage` que pertenecen a la app. */
const LOCAL_PREFIXES = ['hepa.', 'hepaAdmin.', 'firebase:'];

/**
 * Borra las claves de `localStorage` de la app.
 * @param {Storage} [storage] almacenamiento (por defecto `localStorage`)
 * @returns {string[]} claves eliminadas
 */
export function clearLocalStorageKeys(storage = globalThis.localStorage) {
  const removed = [];
  if (!storage) return removed;
  try {
    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }
    keys
      .filter((key) => LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix)))
      .forEach((key) => {
        storage.removeItem(key);
        removed.push(key);
      });
  } catch {
    // Almacenamiento bloqueado: se sigue con el resto de la limpieza.
  }
  return removed;
}

/**
 * Borra las bases de IndexedDB de Firebase (Auth y caché de Firestore).
 *
 * `indexedDB.databases()` no existe en todos los navegadores; cuando falta se
 * borran solo las bases cuyo nombre se conoce.
 *
 * @param {{databases?: Function, deleteDatabase: Function}} [indexedDb]
 * @param {string[]} [knownNames] nombres a borrar si no se puede listar
 * @returns {Promise<string[]>} bases borradas
 */
export async function clearIndexedDatabases(indexedDb = globalThis.indexedDB, knownNames = []) {
  if (!indexedDb) return [];
  const names = new Set(knownNames.filter(Boolean));
  try {
    if (typeof indexedDb.databases === 'function') {
      const listed = await indexedDb.databases();
      (listed ?? []).forEach((database) => {
        if (database?.name) names.add(database.name);
      });
    }
  } catch {
    // Sin listado: quedan solo los nombres conocidos.
  }
  const deleted = [];
  for (const name of names) {
    const ok = await new Promise((resolve) => {
      try {
        const request = indexedDb.deleteDatabase(name);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
        request.onblocked = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (ok) deleted.push(name);
  }
  return deleted;
}

/** Borra las cachés del navegador que deja el SDK de Firebase. */
export async function clearFirebaseCaches(cacheStorage = globalThis.caches) {
  if (!cacheStorage) return [];
  const removed = [];
  try {
    const keys = await cacheStorage.keys();
    for (const key of keys) {
      if (String(key).startsWith('firebase')) {
        if (await cacheStorage.delete(key)) removed.push(key);
      }
    }
  } catch {
    // Sin Cache Storage: nada que borrar.
  }
  return removed;
}

/**
 * Borra TODO lo local. La sesión del kiosco se cierra antes, en `auth.js`.
 *
 * @param {{indexedDb?: object, cacheStorage?: object, storage?: Storage, names?: string[]}} [options]
 * @returns {Promise<{keys: string[], databases: string[], caches: string[]}>}
 */
export async function purgeDeviceData({ indexedDb, cacheStorage, storage, names = [] } = {}) {
  clearSubscriptions();
  clearLedger();
  clearLocalIndex();
  resetCounters();
  const keys = clearLocalStorageKeys(storage);
  const databases = await clearIndexedDatabases(indexedDb, names);
  const caches = await clearFirebaseCaches(cacheStorage);
  return { keys, databases, caches };
}

/** Nombres de las claves de la app (útil para pruebas y documentación). */
export const APP_STORAGE_PREFIXES = Object.freeze([...LOCAL_PREFIXES]);

/** Claves conocidas, documentadas para soporte. */
export const APP_STORAGE_KEYS = STORAGE_KEYS;
