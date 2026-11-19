/**
 * Registro LOCAL de las violaciones de Content-Security-Policy.
 *
 * Escucha el evento `securitypolicyviolation` de la CSP **real** de producción
 * (la de `firebase.json`, sin equivalentes) y guarda SOLO:
 *  - la directiva violada (`script-src`, `connect-src`…);
 *  - el ORIGEN de la URI bloqueada (esquema + host), nunca la ruta completa;
 *  - si fue un `eval` (`blockedURI` = `eval`).
 *
 * No se envían a ningún servicio y quedan en memoria (se pierden al recargar),
 * igual que el registro de últimos errores. Se muestran en «Detalles técnicos».
 *
 * NOTA: una prueba con un servidor que aplica una CSP "equivalente" no vale;
 * el registro se comprueba contra las cabeceras reales de `firebase.json`
 * servidas por un servidor de pruebas, y en producción se ve en el teléfono.
 */

/** Máximo de violaciones guardadas. */
export const MAX_CSP_VIOLATIONS = 10;

/**
 * Reduce la URI bloqueada a su origen (esquema://host), sin ruta ni query.
 * @param {string} uri
 * @returns {string}
 */
export function origenURI(uri = '') {
  const texto = String(uri).trim();
  if (!texto) return '';
  if (texto === 'eval' || texto === 'inline' || texto === 'data') return texto;
  try {
    const url = new URL(texto);
    // `blob:` y `data:` comparten método; el origen es lo único que ayuda.
    return `${url.protocol}//${url.host}`;
  } catch {
    // Sin URL válida (relativa o vacía): no se expone la cadena.
    return '';
  }
}

/**
 * Crea el registro de violaciones de CSP.
 *
 * @param {object} [options]
 * @param {number} [options.limit]
 * @param {Element|object} [options.document] documento donde escuchar
 * @returns {{inicio: () => () => void, listar: () => Array, limpiar: () => void, añadir: (e: any) => void}}
 */
export function createCspViolations({ limit = MAX_CSP_VIOLATIONS, document: doc = globalThis.document } = {}) {
  /** @type {Array<{directiva: string, uri: string, origen: string, at: number}>} */
  let entradas = [];
  let escuchando = false;

  /** Normaliza y apunta un evento (o un objeto equivalente en las pruebas). */
  const añadir = (evento) => {
    const directiva = String(evento?.effectiveDirective ?? evento?.violatedDirective ?? '').slice(0, 60);
    const uri = origenURI(evento?.blockedURI ?? evento?.blockedUri ?? '');
    const entrada = { directiva, uri, origen: uri, at: Date.now() };
    // Sin cambios reales se evita duplicar (una misma página puede repetirlos).
    const repetida = entradas.find((item) => item.directiva === directiva && item.uri === uri);
    if (repetida) {
      repetida.at = entrada.at;
      return;
    }
    entradas = [entrada, ...entradas].slice(0, Math.max(1, limit));
  };

  return {
    añadir,
    /**
     * Empieza a escuchar. Devuelve la función para dejar de escuchar.
     * @returns {() => void}
     */
    inicio() {
      if (escuchando || !doc?.addEventListener) return () => {};
      doc.addEventListener('securitypolicyviolation', añadir);
      escuchando = true;
      return () => {
        doc.removeEventListener('securitypolicyviolation', añadir);
        escuchando = false;
      };
    },
    /** Copia de las violaciones (más recientes primero). */
    listar() {
      return entradas.map((item) => ({ ...item }));
    },
    /** Vacía el registro (solo afecta a esta pestaña). */
    limpiar() {
      entradas = [];
    },
  };
}

/**
 * Una línea apta para el registro de últimos errores (sin datos personales).
 * @param {{directiva: string, uri: string}} entrada
 */
export function describirCsp(entrada) {
  return `CSP ${entrada.directiva || 'directiva desconocida'} → ${entrada.uri || 'URI oculta'}`;
}
