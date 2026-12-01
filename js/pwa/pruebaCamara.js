/**
 * «Probar cámara»: abre la cámara SOLO para comprobar que funciona.
 *
 * No registra nada, no envía nada y no guarda nada: pide un stream de vídeo,
 * lo apaga enseguida y devuelve el resultado con el `error.name` exacto.
 */
import {
  CAMERA_ERRORS,
  cameraErrorMessage,
  cameraErrorTitle,
  defaultFacingForPlatform,
  detectPlatform,
  parseCameraError,
  stopStream,
} from '../pwa/camera.js';

/** Tiempo máximo que se espera a que la cámara responda. */
export const CAMERA_TEST_TIMEOUT_MS = 8000;

/**
 * Resultado legible de una prueba (función pura, para poder probarla).
 *
 * El mapeo de errores NO se duplica: se reutiliza `cameraErrorMessage()` y
 * `cameraErrorTitle()` de `js/pwa/camera.js`, así que «Probar cámara» explica
 * `AbortError`, `SecurityError`, `TimeoutError` y `TrackStartError` igual que
 * el escáner.
 *
 * @param {{ok: boolean, errorName?: string, devolvioVideo?: boolean, secure?: boolean}} prueba
 * @returns {{exito: boolean, titulo: string, detalle: string, errorName: string}}
 */
export function describirPruebaCamara({ ok, errorName = '', devolvioVideo = false, secure = true } = {}) {
  if (ok) {
    return {
      exito: true,
      titulo: 'La cámara funciona',
      detalle: devolvioVideo
        ? 'Se abrió la cámara y entregó imagen. Ya se cerró; no se guardó nada.'
        : 'Se abrió la cámara pero no entregó imagen todavía. Pulsa "Reintentar" en el escáner.',
      errorName: '',
    };
  }
  const nombre = String(errorName ?? '');
  const mensaje = !secure && !nombre
    ? CAMERA_ERRORS.insecure
    : cameraErrorMessage({ name: nombre, message: nombre });
  const tituloTecnico = cameraErrorTitle(parseCameraError({ name: nombre }).name);
  return {
    exito: false,
    titulo: 'La cámara NO funciona',
    // Se añade el motivo corto para que, sin abrir «Detalles técnicos», se
    // entienda qué pasó («Falta el permiso de cámara. …»).
    detalle: nombre ? `${tituloTecnico}. ${mensaje}` : mensaje,
    errorName: nombre || '(sin nombre)',
  };
}

/**
 * Abre la cámara, comprueba si entrega imagen y la cierra.
 *
 * Prueba la MISMA cámara que abrirá el escáner por defecto en este dispositivo:
 * `defaultFacingForPlatform(detectPlatform())` (trasera en teléfono, frontal en
 * PC y tablet). Así el resultado de la prueba refleja lo que verá la persona.
 *
 * @param {object} [env]
 * @param {object} [env.nav] navigator
 * @param {number} [env.timeoutMs]
 * @param {object} [env.hints] pistas de `detectPlatform()` (pruebas)
 * @returns {Promise<{ok: boolean, errorName: string, devolvioVideo: boolean, secure: boolean, facingMode: string}>}
 */
export async function probarCamara({
  nav = globalThis.navigator,
  timeoutMs = CAMERA_TEST_TIMEOUT_MS,
  hints = {},
} = {}) {
  const secure = globalThis.window?.isSecureContext !== false;
  const facingMode = defaultFacingForPlatform(detectPlatform(hints));
  if (!nav?.mediaDevices?.getUserMedia) {
    return { ok: false, errorName: 'Unsupported', devolvioVideo: false, secure, facingMode };
  }
  let stream = null;
  try {
    stream = await Promise.race([
      nav.mediaDevices.getUserMedia({ video: { facingMode } }),
      new Promise((_, rechazar) => setTimeout(() => rechazar(Object.assign(new Error('sin respuesta'), { name: 'TimeoutError' })), timeoutMs)),
    ]);
    const pista = stream?.getVideoTracks?.()[0];
    return {
      ok: true,
      errorName: '',
      devolvioVideo: Boolean(pista && pista.readyState === 'live'),
      secure,
      facingMode,
    };
  } catch (error) {
    return { ok: false, errorName: String(error?.name ?? 'Error'), devolvioVideo: false, secure, facingMode };
  } finally {
    // La pista se cierra SIEMPRE: la prueba no deja la cámara ocupada.
    stopStream(stream);
  }
}
