/**
 * Índice mínimo del kiosco (Opción 1 aprobada).
 *
 * Permite validar códigos sin conexión sin descargar la colección completa
 * de personas. Solo guarda datos mínimos:
 *
 *   settings/kiosk_index = { updatedAt, people: [{ code, name, active }] }
 *
 * - El panel de administración lo actualiza en la MISMA operación que el
 *   cambio de persona (ver `js/repository.js`).
 * - El kiosco hace `get` al arrancar y al recuperar la red, y lo guarda en
 *   localStorage con su `updatedAt`.
 * - Sin red y sin el código en el índice no se registra nada inventado.
 * - Se borra al cerrar la sesión de administrador en este dispositivo.
 */
import { STORAGE_KEYS } from '../config.js';
import { getPersonShortName, normalizeCode } from '../utils/id.js';

/** Lee el índice guardado en el dispositivo. */
export function readLocalIndex() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.kioskIndex);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.people)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Guarda el índice en el dispositivo. */
export function writeLocalIndex(index) {
  try {
    localStorage.setItem(STORAGE_KEYS.kioskIndex, JSON.stringify(index));
  } catch {
    // Sin almacenamiento disponible: se seguirá validando contra el servidor.
  }
  return index;
}

/** Borra el índice local (se llama al cerrar sesión de administrador). */
export function clearLocalIndex() {
  try {
    localStorage.removeItem(STORAGE_KEYS.kioskIndex);
  } catch {
    // Sin acceso al almacenamiento.
  }
}

/**
 * Normaliza la lista de personas al formato mínimo del índice.
 * @param {Array<{code: string, name: string, active: boolean}>} people
 */
export function toIndexEntries(people) {
  return people.map((person) => ({
    code: normalizeCode(person.code ?? person.id ?? ''),
    name: getPersonShortName(person.name ?? ''),
    active: person.active !== false,
  })).filter((person) => person.code);
}

/**
 * Busca una persona en el índice local.
 * @param {string} code código normalizado
 * @returns {{code:string, name:string, active:boolean, id:string}|null}
 */
export function findInIndex(code) {
  const normalized = normalizeCode(code);
  const index = readLocalIndex();
  if (!index) return null;
  const found = index.people.find((person) => person.code === normalized);
  if (!found) return null;
  // Se devuelve con la forma del modelo de persona para reutilizar la lógica.
  return { id: found.code, code: found.code, name: found.name, role: '', active: found.active !== false };
}

/** Indica si hay un índice disponible en el dispositivo. */
export function hasLocalIndex() {
  const index = readLocalIndex();
  return Boolean(index && Array.isArray(index.people) && index.people.length >= 0);
}

/** Número de personas guardadas en el índice local. */
export function indexSize() {
  const index = readLocalIndex();
  return index?.people?.length ?? 0;
}
