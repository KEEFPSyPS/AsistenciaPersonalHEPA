/**
 * Pantalla de diagnóstico (1.0.1): diagnóstico de cámara y entorno.
 *
 * Reúne lo que se puede ver en el teléfono SIN cable:
 *  - «Probar cámara»: abre la cámara solo para comprobar y muestra el
 *    `error.name` exacto (no registra nada);
 *  - «Detalles técnicos»: texto plegable y copiable, SIN datos personales
 *    (contexto seguro, permiso, nº de cámaras, Web Locks, Chrome, versión y
 *    violaciones de CSP: directiva + origen).
 *
 * Todo lo observable sale de módulos puros y probados
 * (`utils/diagnosticoEntorno.js`, `utils/cspReportes.js`, `pwa/pruebaCamara.js`).
 */
import { byId, setHidden, setText } from '../utils/dom.js';
import { VERSION_LABEL } from '../config.js';
import { recolectarDiagnostico, textoDetallesTecnicos } from '../utils/diagnosticoEntorno.js';
import { describirCsp } from '../utils/cspReportes.js';
import { describirPruebaCamara, probarCamara } from '../pwa/pruebaCamara.js';

/** Último `error.name` de una prueba (solo para el texto de detalles). */
let ultimoErrorName = '';

/**
 * Copia un texto al portapapeles. Usa la API moderna y, si no está, un
 * `textarea` temporal (compatible con Chrome de Android).
 * @param {string} texto
 * @returns {Promise<boolean>}
 */
export async function copiarTexto(texto) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Se intenta el método clásico.
  }
  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.className = 'visually-hidden-input';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Construye el texto de «Detalles técnicos».
 * @param {{csp?: {listar: () => Array}}|null} [registroCsp]
 */
export async function textoDiagnostico(registroCsp = null) {
  const diag = await recolectarDiagnostico({ appVersion: VERSION_LABEL });
  const violaciones = registroCsp?.listar?.() ?? [];
  return textoDetallesTecnicos(diag, { errorName: ultimoErrorName, cspViolations: violaciones });
}

/**
 * Pinta la fila de versión y el texto de detalles en la pantalla de admin.
 * @param {object|null} [registroCsp]
 */
export async function renderDiagnosticoTecnico(registroCsp = null) {
  setText('diag-version', `Versión: ${VERSION_LABEL}`);
  const texto = await textoDiagnostico(registroCsp);
  const host = byId('diag-technical-text');
  if (host) host.textContent = texto;
  return texto;
}

/** Ejecuta «Probar cámara» y muestra el resultado. */
export async function ejecutarPruebaCamara() {
  const host = byId('camera-test-result');
  if (host) {
    setHidden(host, false);
    host.textContent = 'Comprobando la cámara…';
  }
  const prueba = await probarCamara();
  const descripcion = describirPruebaCamara(prueba);
  ultimoErrorName = descripcion.errorName;
  if (host) {
    host.textContent = `${descripcion.titulo}. ${descripcion.detalle}`
      + (descripcion.errorName ? ` (error.name: ${descripcion.errorName})` : '');
    host.dataset.exito = String(descripcion.exito);
  }
  return descripcion;
}

/**
 * Pinta el aviso de error de cámara del kiosco (sustituye al toast genérico).
 *
 * @param {{titulo: string, mensaje: string, errorName?: string}} datos
 * @param {object|null} [registroCsp]
 */
export async function renderCameraError({ titulo, mensaje, errorName = '' }, registroCsp = null) {
  ultimoErrorName = errorName;
  setText('camera-error-title', titulo);
  setText('camera-error-message', mensaje);
  const texto = await textoDiagnostico(registroCsp);
  const host = byId('camera-details-text');
  if (host) host.textContent = texto;
  setHidden('camera-error', false);
}

/** Oculta el aviso de error de cámara. */
export function hideCameraError() {
  setHidden('camera-error', true);
}

/** Línea corta de una violación de CSP para el registro de errores. */
export function lineaCsp(entrada) {
  return describirCsp(entrada);
}
