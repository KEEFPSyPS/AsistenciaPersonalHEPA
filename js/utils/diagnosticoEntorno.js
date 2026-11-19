/**
 * Diagnóstico del ENTORNO del dispositivo (cámara, pestaña, CSP).
 *
 * Lo usa la pantalla de diagnóstico del panel y el aviso de fallo de cámara para
 * poder pegar un bloque de «Detalles técnicos» **sin datos personales**.
 *
 * Reglas de privacidad (igual que A-015):
 *  - Nunca se incluyen nombres, códigos, correos, rutas de Firestore ni el
 *    `deviceId` completo de una cámara (solo si HAY o NO preferencia guardada).
 *  - El texto copiable se construye aquí (función pura): la vista solo lo pinta.
 *
 * El módulo es puro respecto al DOM: recibe el medio ambiente (navigator,
 * window, storage) para poder probarlo con Vitest sin navegador.
 */

/** Clave de localStorage donde vive la preferencia de cámara. */
const CAMERA_STORAGE_KEY = 'hepa.cameraId';

/**
 * Estado del permiso de cámara según la Permissions API.
 *
 * En Android/Chrome una PWA instalada (WebAPK) y una pestaña del mismo origen
 * PUEDEN obtener estados distintos, por eso el estado se lee EN el contexto
 * donde se está ejecutando la app.
 *
 * @param {object} [env]
 * @param {object} [env.nav] navigator (por defecto `globalThis.navigator`)
 * @returns {Promise<'granted'|'denied'|'prompt'|'no-soportado'|'error'>}
 */
export async function camaraPermiso({ nav = globalThis.navigator } = {}) {
  try {
    if (!nav?.permissions?.query) return 'no-soportado';
    const status = await nav.permissions.query({ name: 'camera' });
    return ['granted', 'denied', 'prompt'].includes(status.state) ? status.state : 'no-soportado';
  } catch {
    // Chrome de escritorio no admite `{ name: 'camera' }` en permissions.query.
    return 'no-soportado';
  }
}

/**
 * Número de cámaras (`videoinput`) que ve este contexto.
 *
 * Sin permiso concedido los navegadores suelen devolver 0 dispositivos o
 * etiquetas vacías: eso explica el mensaje genérico que ve el usuario.
 *
 * @param {object} [env]
 * @returns {Promise<{total: number, conEtiqueta: number}|{error: string}>}
 */
export async function camarasDisponibles({ nav = globalThis.navigator } = {}) {
  try {
    if (!nav?.mediaDevices?.enumerateDevices) return { error: 'no-soportado' };
    const devices = await nav.mediaDevices.enumerateDevices();
    const cameras = devices.filter((device) => device.kind === 'videoinput');
    return {
      total: cameras.length,
      conEtiqueta: cameras.filter((device) => Boolean(device.label)).length,
    };
  } catch (error) {
    return { error: String(error?.name ?? 'error') };
  }
}

/**
 * Estado del candado de pestaña (A-005) sin pedirlo de nuevo.
 *
 * `navigator.locks.query()` informa si el candado `hepa-kiosco` está tomado.
 * Es SOLO lectura: no altera el bloqueo.
 *
 * @param {object} [env]
 * @param {string} [lockName]
 * @returns {Promise<'activo-en-esta'|'tomado-por-otra'|'libre'|'no-soportado'|'error'>}
 */
export async function estadoBloqueoPestana({ nav = globalThis.navigator, lockName = 'hepa-kiosco' } = {}) {
  try {
    if (!nav?.locks?.query) return 'no-soportado';
    const { held = [], pending = [] } = await nav.locks.query();
    const nuestro = held.some((lock) => lock.name === lockName);
    // Solo hay un candado por dispositivo: si esta app lo tiene y no hay cola,
    // esta es la instancia activa.
    if (nuestro && pending.length === 0) return 'activo-en-esta';
    if (held.length > 0) return 'tomado-por-otra';
    return 'libre';
  } catch {
    return 'error';
  }
}

/**
 * Versión de Chrome deducida del User-Agent (patrón estándar de Chromium).
 *
 * Es lo único del User-Agent que se conserva: no se guarda la cadena completa
 * porque puede identificar el modelo del teléfono.
 *
 * @param {string} userAgent
 * @returns {string} p. ej. `142.0.7444.0`; cadena vacía si no se reconoce
 */
export function versionDeChrome(userAgent = '') {
  const encontrado = /Chrome\/(\d+\.\d+\.\d+\.\d+)/.exec(String(userAgent));
  return encontrado ? encontrado[1] : '';
}

/**
 * Indica si el contexto es seguro. Es SOLO defensa: la app se usa por HTTPS,
 * también dentro de la PWA instalada, así que no es la causa del incidente.
 * @param {object} [env]
 */
export function contextoSeguro({ win = globalThis.window } = {}) {
  return win?.isSecureContext !== false;
}

/**
 * Reúne el diagnóstico completo del dispositivo.
 *
 * @param {object} [env]
 * @param {object} [env.nav]
 * @param {object} [env.win]
 * @param {object} [env.storage] localStorage (o un doble en las pruebas)
 * @param {string} [env.appVersion] versión publicada (la inyecta el build)
 * @returns {Promise<object>} objeto plano listo para mostrar y copiar
 */
export async function recolectarDiagnostico({ nav = globalThis.navigator, win = globalThis.window, storage, appVersion = '' } = {}) {
  const [permiso, camaras, bloqueo] = await Promise.all([
    camaraPermiso({ nav }),
    camarasDisponibles({ nav }),
    estadoBloqueoPestana({ nav }),
  ]);
  let preferenciaGuardada = false;
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    preferenciaGuardada = Boolean(store?.getItem(CAMERA_STORAGE_KEY));
  } catch {
    preferenciaGuardada = false;
  }
  return {
    appVersion: String(appVersion ?? ''),
    isSecureContext: contextoSeguro({ win }),
    permiso,
    camaras,
    bloqueo,
    chrome: versionDeChrome(nav?.userAgent ?? ''),
    preferenciaGuardada,
    // `display-mode: standalone` es lo que usa una PWA instalada (WebAPK).
    pwaInstalada: Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches)
      || win?.navigator?.standalone === true,
  };
}

/** Etiquetas en español de cada estado (pantalla y texto copiable). */
export const TEXTOS_DIAGNOSTICO = Object.freeze({
  permiso: {
    granted: 'concedido',
    denied: 'denegado',
    prompt: 'sin decidir (se preguntará)',
    'no-soportado': 'no consultable en este navegador',
    error: 'error al consultar',
  },
  bloqueo: {
    'activo-en-esta': 'activo en esta pestaña/app',
    'tomado-por-otra': 'tomado por otra pestaña o la PWA',
    libre: 'libre',
    'no-soportado': 'Web Locks no disponible',
    error: 'error al consultar',
  },
});

/**
 * Texto de «Detalles técnicos» (plegable y copiable). SIN datos personales.
 *
 * @param {object} diag resultado de `recolectarDiagnostico()`
 * @param {object} [extra]
 * @param {string} [extra.errorName] `error.name` exacto del último fallo
 * @param {Array<{directiva: string, uri: string}>} [extra.cspViolations]
 * @returns {string}
 */
export function textoDetallesTecnicos(diag = {}, { errorName = '', cspViolations = [] } = {}) {
  const permiso = TEXTOS_DIAGNOSTICO.permiso[diag.permiso] ?? String(diag.permiso ?? '—');
  const bloqueo = TEXTOS_DIAGNOSTICO.bloqueo[diag.bloqueo] ?? String(diag.bloqueo ?? '—');
  const camaras = diag.camaras && 'total' in diag.camaras
    ? `${diag.camaras.total} (con nombre: ${diag.camaras.conEtiqueta})`
    : `no consultable (${diag.camaras?.error ?? 'sin datos'})`;
  const lineas = [
    `Versión de la app: ${diag.appVersion || 'desconocida'}`,
    `Contexto seguro (HTTPS): ${diag.isSecureContext ? 'sí' : 'no'}`,
    `Permiso de cámara: ${permiso}`,
    `Cámaras detectadas: ${camaras}`,
    `Pestaña activa (Web Locks): ${bloqueo}`,
    `Chrome: ${diag.chrome || 'no se pudo leer'}`,
    `PWA instalada: ${diag.pwaInstalada ? 'sí' : 'no'}`,
    `Cámara con preferencia guardada: ${diag.preferenciaGuardada ? 'sí' : 'no'}`,
    `error.name: ${errorName || '—'}`,
  ];
  if (cspViolations.length > 0) {
    lineas.push('Violaciones de CSP:');
    cspViolations.slice(0, 5).forEach((violacion) => {
      lineas.push(`  · ${violacion.directiva || 'directiva desconocida'} → ${violacion.uri || 'URI oculta'}`);
    });
  }
  return lineas.join('\n');
}
