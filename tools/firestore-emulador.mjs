/**
 * Recuento de documentos del EMULADOR de Firestore, por REST y con validación.
 *
 * Antes la prueba usaba una URL sin la cabecera de emulador y recibía `-1`
 * («no pude listar»), de modo que «0 documentos» no demostraba nada. Aquí el
 * recuento:
 *  - usa la ruta REST correcta (`/v1/projects/<proyecto>/databases/(default)/documents/<colección>`);
 *  - envía `Authorization: Bearer owner`, que es lo que acepta el emulador;
 *  - valida la respuesta y **lanza** si no puede contar (nunca devuelve `-1`).
 */

const HOST_POR_DEFECTO = '127.0.0.1:8080';

/**
 * Lista los documentos de una colección de nivel raíz del emulador.
 *
 * @param {string} coleccion p. ej. `attendance_logs`
 * @param {{host?: string, proyecto?: string, fetchImpl?: Function}} [options]
 * @returns {Promise<Array<object>>} documentos (`{name, fields}`)
 * @throws {Error} si el emulador no responde o contesta con error
 */
export async function listarColeccion(coleccion, { host = HOST_POR_DEFECTO, proyecto = 'demo-hepa', fetchImpl } = {}) {
  const fetchFn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) throw new Error('No hay fetch disponible para contar documentos.');
  const url = `http://${host}/v1/projects/${proyecto}/databases/(default)/documents/${coleccion}`;
  const respuesta = await fetchFn(url, {
    headers: { authorization: 'Bearer owner', accept: 'application/json' },
  });
  if (!respuesta.ok) {
    const cuerpo = await respuesta.text().catch(() => '');
    throw new Error(`El emulador respondió ${respuesta.status} al listar ${coleccion}: ${cuerpo.slice(0, 200)}`);
  }
  const datos = await respuesta.json();
  if (!datos || !Array.isArray(datos.documents)) {
    // Una colección vacía viene sin `documents`: eso es un 0 VÁLIDO.
    if (datos && datos.documents === undefined) return [];
    throw new Error(`Respuesta inesperada del emulador al listar ${coleccion}`);
  }
  return datos.documents;
}

/**
 * Cuenta documentos y VALIDA el resultado: si no es un número entero ≥ 0, lanza.
 *
 * @param {string} coleccion
 * @param {object} [options] ver `listarColeccion`
 * @returns {Promise<number>}
 */
export async function contarDocumentos(coleccion, options = {}) {
  const documentos = await listarColeccion(coleccion, options);
  const total = documentos.length;
  if (!Number.isInteger(total) || total < 0) {
    throw new Error(`Recuento no válido de ${coleccion}: ${total}`);
  }
  return total;
}

/**
 * Comprueba que el recuento es válido (para usarlo en las aserciones).
 * @param {number} total
 * @returns {boolean}
 */
export function recuentoValido(total) {
  return Number.isInteger(total) && total >= 0;
}
