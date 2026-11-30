/**
 * Versión visible de la app: `1.0.1 · a1b2c3d · 2026-11-18`.
 *
 * Sirve para saber qué versión corre cada dispositivo (teléfono, tablet, PC)
 * sin abrir herramientas de desarrollo. Lo componen:
 *  - la versión de `package.json` (la inyecta `scripts/build.mjs`);
 *  - el commit corto (`GITHUB_SHA`, que Firebase Hosting inyecta en las
 *    Actions; si no existe, el commit local que pasa el build);
 *  - la fecha del build.
 *
 * El módulo es PURO: no toca el DOM ni el almacenamiento, para poder probarlo.
 */

/** Distintivo en el título de una pestaña (marcador de posición). */
export const VERSION_SEPARATOR = ' · ';

/**
 * Identificador corto del commit (7 caracteres, como `git log --oneline`).
 * @param {string} sha SHA completo o de GitHub Actions
 * @returns {string} cadena vacía si no hay SHA válido
 */
export function shortCommit(sha = '') {
  const limpio = String(sha).trim().replace(/[^0-9a-fA-F]/g, '');
  return limpio.length >= 7 ? limpio.slice(0, 7).toLowerCase() : '';
}

/**
 * Texto de versión legible.
 *
 * @param {object} info
 * @param {string} [info.version] versión de package.json (`1.0.1`)
 * @param {string} [info.commit] SHA (corto o completo)
 * @param {string} [info.builtAt] fecha ISO del build (`2026-11-18T…Z`)
 * @returns {string} p. ej. `1.0.1 · a1b2c3d · 2026-11-18`; `desconocida` si falta todo
 */
export function versionVisible({ version = '', commit = '', builtAt = '' } = {}) {
  const partes = [
    String(version || '').trim(),
    shortCommit(commit),
    String(builtAt || '').slice(0, 10), // AAAA-MM-DD del ISO 8601
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(VERSION_SEPARATOR) : 'desconocida';
}

/**
 * ¿La versión de este dispositivo es más antigua que la publicada?
 *
 * Compara la VERSIÓN SEMÁNTICA (1.0.1 < 1.0.2). Si falta cualquiera de las dos
 * o el build de este dispositivo no tiene los datos, devuelve `null` (no se
 * puede afirmar nada y NO se pinta ningún aviso).
 *
 * @param {string} local texto de `versionVisible()` del build en uso
 * @param {string} publicada versión recuperada del sitio (`version.json`)
 * @returns {boolean|null}
 */
export function esVersionAntigua(local = '', publicada = '') {
  const propia = parseVersion(local);
  const nueva = parseVersion(publicada);
  if (!propia || !nueva) return null;
  const max = Math.max(propia.length, nueva.length);
  for (let index = 0; index < max; index += 1) {
    const a = propia[index] ?? 0;
    const b = nueva[index] ?? 0;
    if (a < b) return true;
    if (a > b) return false;
  }
  return false;
}

/** Extrae los números iniciales de una versión: `1.0.1 · a1b2c3d…` → [1,0,1]. */
function parseVersion(texto = '') {
  // Recorrido carácter a carácter: sin retroceso, sin regex y sin forma de
  // comportarse de forma cuadrática con entradas largas.
  const limpio = String(texto).trim();
  const numeros = [];
  let posicion = 0;
  while (posicion < limpio.length) {
    let fin = posicion;
    while (fin < limpio.length && limpio[fin] >= '0' && limpio[fin] <= '9') fin += 1;
    if (fin === posicion) {
      if (numeros.length === 0) break; // no empieza por número: no es una versión
      posicion = fin; // decimal o texto después de un número: sigue con el número
      continue;
    }
    numeros.push(Number(limpio.slice(posicion, fin)));
    if (limpio[fin] !== '.') break;
    posicion = fin + 1;
  }
  return numeros.length > 0 ? numeros : null;
}

/** Versión base (sin fecha ni commit) para comparar o publicar. */
export function versionBase(texto = '') {
  const numeros = parseVersion(texto);
  return numeros ? numeros.join('.') : '';
}

/** Marca que indica que el árbol de trabajo tenía cambios sin confirmar. */
export const MARCA_ARBOL_SUCIO = '+';

/**
 * Indica si hay cambios sin confirmar (salida de `git status --porcelain`).
 * @param {string} salida
 * @returns {boolean}
 */
export function arbolSucio(salida = '') {
  return String(salida).trim().length > 0;
}

/**
 * Commit con la marca de árbol sucio: `18364be` (limpio) o `18364be+` (sucio).
 * Sin commit y árbol sucio → `sin-confirmar`.
 *
 * @param {string} commit SHA (corto o completo)
 * @param {boolean} sucio
 * @returns {string}
 */
export function commitParaVersion(commit = '', sucio = false) {
  const corto = shortCommit(commit);
  if (!corto) return sucio ? 'sin-confirmar' : '';
  return sucio ? `${corto}${MARCA_ARBOL_SUCIO}` : corto;
}
