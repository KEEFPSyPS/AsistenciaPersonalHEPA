/**
 * Utilidades del índice del kiosco para el panel de administración (A-006).
 *
 * El índice vive en `settings/kiosk_index` como `{ updatedAt, people }`.
 * Estas funciones son PURAS (no tocan Firestore) para poder probarlas: la
 * escritura en sí está en `js/repository.js`, dentro de una transacción que
 * relee el índice antes de escribir.
 */
import { getPersonShortName, normalizeCode } from './id.js';

/** Tamaño de lote al reconstruir el índice desde `employees`. */
export const INDEX_REBUILD_BATCH = 400;

/**
 * Convierte una persona al formato mínimo del índice.
 * @param {{code?: string, id?: string, name?: string, active?: boolean}} person
 */
export function toIndexEntry(person) {
  return {
    code: normalizeCode(person.code ?? person.id ?? ''),
    name: getPersonShortName(person.name ?? ''),
    active: person.active !== false,
  };
}

/**
 * Inserta o reemplaza una entrada del índice sin duplicar el código.
 * @param {Array<object>} people índice actual
 * @param {object} entry entrada nueva
 */
export function upsertIndexEntry(people, entry) {
  const list = Array.isArray(people) ? people : [];
  return [...list.filter((item) => item.code !== entry.code), entry];
}

/**
 * Quita una entrada del índice por código.
 * @param {Array<object>} people índice actual
 * @param {string} code código normalizado
 */
export function removeIndexEntry(people, code) {
  const normalized = normalizeCode(code);
  return (Array.isArray(people) ? people : []).filter((item) => item.code !== normalized);
}

/**
 * Aplica en memoria los cambios de UNA persona al índice releído.
 *
 * Es lo que ejecuta la transacción del panel: recibe el índice que acaba de
 * leer el servidor y devuelve el índice nuevo. Así dos administradores que
 * editan a la vez no se pisan (cada uno parte de la última versión).
 *
 * @param {Array<object>} people índice leído dentro de la transacción
 * @param {'upsert'|'remove'} operation
 * @param {{code: string, name?: string, active?: boolean}|string} payload
 */
export function applyIndexChange(people, operation, payload) {
  if (operation === 'remove') return removeIndexEntry(people, typeof payload === 'string' ? payload : payload.code);
  const entry = typeof payload === 'string' ? { code: payload } : payload;
  return upsertIndexEntry(people, toIndexEntry(entry));
}

/**
 * Texto legible de la antigüedad del índice del kiosco.
 * @param {object|number|null} updatedAt `Timestamp` de Firestore, ms o null
 * @param {number} [now]
 * @returns {string}
 */
export function describeIndexAge(updatedAt, now = Date.now()) {
  const ms = toMillis(updatedAt);
  if (!ms) return 'desconocida';
  const diffMinutes = Math.max(0, Math.floor((now - ms) / 60000));
  if (diffMinutes < 1) return 'hace menos de un minuto';
  if (diffMinutes < 60) return `hace ${diffMinutes} min`;
  const hours = Math.floor(diffMinutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} días`;
}

/** Convierte un `Timestamp` de Firestore, un Date o un número a milisegundos. */
export function toMillis(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return 0;
}

/**
 * Estimación de lecturas que costará reconstruir el índice (A-006).
 * Son las páginas de 400 documentos más la lectura del índice actual.
 * @param {number} people
 */
export function estimateRebuildReads(people) {
  const count = Number.isFinite(people) ? Math.max(0, people) : 0;
  return Math.ceil(count / INDEX_REBUILD_BATCH) + 1;
}

/**
 * Divide una lista en lotes del tamaño indicado.
 *
 * Firestore limita a 500 operaciones por lote; al reconstruir el índice con
 * cientos de personas (y al borrar una persona con muchas subcolecciones) se
 * trabaja en lotes de 400 para dejar margen (A-028).
 *
 * @param {Array<T>} items
 * @param {number} [size]
 * @returns {Array<Array<T>>}
 * @template T
 */
export function chunk(items, size = INDEX_REBUILD_BATCH) {
  const list = Array.isArray(items) ? items : [];
  const step = Math.max(1, Number(size) || INDEX_REBUILD_BATCH);
  const chunks = [];
  for (let index = 0; index < list.length; index += step) {
    chunks.push(list.slice(index, index + step));
  }
  return chunks;
}
