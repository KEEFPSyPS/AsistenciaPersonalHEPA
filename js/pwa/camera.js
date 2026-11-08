/**
 * Cámara: selección de dispositivo, permisos y mensajes claros en español.
 *
 * Una tablet fija suele usar la cámara frontal, así que se recuerda la
 * última cámara elegida en localStorage. Si algo falla, el registro manual
 * por código debe seguir funcionando (nunca se bloquea el kiosco).
 */
import { STORAGE_KEYS } from '../config.js';

/** Mensajes de error de cámara para el usuario. */
export const CAMERA_ERRORS = Object.freeze({
  denied: 'Permiso de cámara denegado. Ábrelo en Chrome: candado de la barra de direcciones → Cámara → Permitir, y recarga la página.',
  busy: 'La cámara está ocupada por otra aplicación. Ciérrala e inténtalo de nuevo.',
  notFound: 'No se detectó ninguna cámara en este dispositivo. Usa "Teclear mi código".',
  insecure: 'La cámara solo funciona con conexión segura (HTTPS). Usa "Teclear mi código".',
  unsupported: 'Este navegador no permite usar la cámara. Usa "Teclear mi código".',
  unknown: 'No se pudo abrir la cámara. Usa "Teclear mi código".',
});

/**
 * Traduce el error de getUserMedia a un mensaje claro.
 * @param {unknown} error
 * @returns {string}
 */
export function cameraErrorMessage(error) {
  switch (error?.name ?? '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return CAMERA_ERRORS.denied;
    case 'NotReadableError':
    case 'TrackStartError':
      return CAMERA_ERRORS.busy;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return CAMERA_ERRORS.notFound;
    default:
      return window.isSecureContext === false ? CAMERA_ERRORS.insecure : CAMERA_ERRORS.unknown;
  }
}

/** Indica si el contexto permite usar la cámara. */
export function isCameraSupported() {
  return Boolean(navigator.mediaDevices?.getUserMedia) && window.isSecureContext !== false;
}

/**
 * Lista las cámaras disponibles.
 * Los nombres solo aparecen después de conceder el permiso.
 * @returns {Promise<Array<{deviceId: string, label: string}>>}
 */
export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'videoinput')
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Cámara ${index + 1}`,
      }));
  } catch {
    return [];
  }
}

/** Cámara guardada por el usuario en este dispositivo. */
export function getSavedCameraId() {
  try {
    return localStorage.getItem(STORAGE_KEYS.cameraId) ?? '';
  } catch {
    return '';
  }
}

/** Guarda la cámara elegida en este dispositivo. */
export function saveCameraId(deviceId) {
  try {
    if (deviceId) localStorage.setItem(STORAGE_KEYS.cameraId, deviceId);
  } catch {
    // Sin almacenamiento: se usará la cámara por defecto.
  }
}

/** Borra la preferencia de cámara. */
export function clearSavedCameraId() {
  try {
    localStorage.removeItem(STORAGE_KEYS.cameraId);
  } catch {
    // Nada que borrar.
  }
}

/**
 * Construye la configuración de la cámara respetando la elegida.
 * @param {string} deviceId
 */
export function cameraConstraints(deviceId = '') {
  if (deviceId) return { deviceId: { exact: deviceId } };
  // Por defecto la trasera; si no existe, el navegador elige.
  return { facingMode: 'environment' };
}
