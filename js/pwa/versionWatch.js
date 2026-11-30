/**
 * Aviso de «versión antigua» (1.0.1).
 *
 * Una vez cada 24 h se lee `version.json` (lo escribe el build) y, si la
 * version publicada es mas nueva que la de este dispositivo, se avisa de forma
 * PERSISTENTE. Nunca recarga: el boton «Actualizar» pasa por el flujo de
 * `register-sw.js`, que respeta un registro en curso.
 *
 * Solo se usa en produccion: en `localhost` (emuladores) el aviso se omite
 * para no depender de una peticion extra.
 */
import { STORAGE_KEYS, USE_EMULATORS, VERSION_LABEL } from '../config.js';
import { esVersionAntigua, versionBase } from '../utils/version.js';

/** 24 horas entre comprobaciones. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Canal entre pestanas y PWA del mismo origen. */
export const VERSION_CHANNEL = 'hepa-version';

/**
 * ¿Toca comprobar ahora?
 * @param {number} lastCheckAt ultima comprobacion (0 si nunca)
 * @param {number} now
 * @param {number} [intervalMs]
 */
export function tocaComprobar(lastCheckAt, now, intervalMs = CHECK_INTERVAL_MS) {
  if (!Number.isFinite(lastCheckAt) || lastCheckAt <= 0) return true;
  return now - lastCheckAt >= intervalMs;
}

/**
 * Lee la version publicada y decide si la de este dispositivo es antigua.
 * No lanza: sin red o sin `version.json` devuelve `null`.
 *
 * @param {{fetchImpl?: Function, baseUrl?: string, ahora?: string}} [options]
 * @returns {Promise<{version: string, antigua: boolean|null}|null>}
 */
export async function comprobarVersionPublicada({ fetchImpl, baseUrl, ahora = VERSION_LABEL } = {}) {
  const fetchFn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return null;
  // Marca de tiempo: evita que el navegador, el service worker o cualquier
  // caché intermedia devuelvan una versión antigua. El archivo NO está en el
  // precache (`globIgnores: ['version.json']` en `vite.config.js`).
  const url = `${baseUrl || ''}version.json?t=${Date.now()}`;
  try {
    const respuesta = await fetchFn(url, { cache: 'no-store', credentials: 'omit' });
    if (!respuesta || !respuesta.ok) return null;
    const datos = await respuesta.json();
    const version = versionBase(datos && datos.version ? datos.version : '');
    if (!version) return null;
    return { version, antigua: esVersionAntigua(ahora, version) };
  } catch {
    return null;
  }
}

/**
 * Comprueba (como maximo una vez al dia) y avisa si hace falta.
 *
 * @param {object} [options]
 * @param {(version: string) => void} [options.onAvisar] se llama si es antigua
 * @param {object} [options.storage] localStorage (o doble en pruebas)
 * @param {() => number} [options.now] reloj
 * @param {Function} [options.fetchImpl]
 * @param {string} [options.baseUrl]
 * @returns {Promise<'sin-comprobacion'|'al-dia'|'antigua'|'sin-datos'>}
 */
export async function revisarVersion({
  onAvisar,
  storage,
  now = () => Date.now(),
  fetchImpl,
  baseUrl,
} = {}) {
  const forzar = Boolean(fetchImpl) && Boolean(storage);
  if (USE_EMULATORS && !forzar) return 'sin-comprobacion';
  let store = storage;
  try {
    store = store || localStorage;
  } catch {
    store = null;
  }
  const ultima = Number(store ? store.getItem(STORAGE_KEYS.lastVersionCheck) : 0) || 0;
  // El reloj es inyectable: con varios anos de epoch, la ventana de 24 h se
  // mide con el mismo reloj que escribe la marca.
  if (ultima > 0 && now() - ultima < CHECK_INTERVAL_MS) return 'al-dia';
  const resultado = await comprobarVersionPublicada({ fetchImpl, baseUrl });
  try {
    store?.setItem(STORAGE_KEYS.lastVersionCheck, String(now()));
    if (resultado) store?.setItem(STORAGE_KEYS.publishedVersion, resultado.version);
  } catch {
    // Sin almacenamiento: la comprobacion se repetira en el proximo arranque.
  }
  if (!resultado) return 'sin-datos';
  if (resultado.antigua) {
    onAvisar?.(resultado.version);
    avisarEntrePestanas(resultado.version);
    return 'antigua';
  }
  return 'al-dia';
}

/**
 * Reparte el aviso entre la pestana y la PWA del mismo origen (si el navegador
 * soporta BroadcastChannel). No hace nada si no existe.
 * @param {string} version
 */
export function avisarEntrePestanas(version) {
  try {
    if (typeof BroadcastChannel !== 'function') return;
    const canal = new BroadcastChannel(VERSION_CHANNEL);
    canal.postMessage({ tipo: 'version-antigua', version });
    canal.close?.();
  } catch {
    // Sin canal: cada contexto comprobara por su cuenta.
  }
}
