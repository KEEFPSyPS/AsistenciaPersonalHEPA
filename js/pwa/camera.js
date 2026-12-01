/**
 * Cámara: selección de dispositivo, permisos y mensajes claros en español.
 *
 * Cada dispositivo usa SU PROPIA cámara: la preferencia se guarda solo en el
 * localStorage de ese dispositivo y se identifica por `deviceId`. Nunca se
 * comparte ni se sincroniza.
 *
 * La lógica de elección vive en `chooseCamera()`, una función pura sin acceso
 * al navegador, para poder probarla con listas simuladas.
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
  /**
   * 1.0.1. Casos que antes caían en `unknown` (el texto genérico que se vio en
   * el teléfono). Cada uno dice qué hacer y ofrece «Reintentar».
   */
  overconstrained: 'La cámara elegida no admite la configuración que se le pidió (resolución o cara). Pulsa "Reintentar" o elige otra cámara.',
  notReadable: 'El sistema cerró o liberó la cámara (otra app, la pantalla se apagó o cambió la app de primer plano). Pulsa "Reintentar".',
  aborted: 'La cámara tardó demasiado en responder. Pulsa "Reintentar".',
  security: 'Chrome bloqueó la cámara por seguridad del sitio. Comprueba la barra de direcciones y pulsa "Reintentar".',
  timeout: 'La cámara no respondió a tiempo. Pulsa "Reintentar".',
});

/**
 * Nombres estándar de error de cámara, del MÁS específico al más general.
 *
 * `html5-qrcode` NO rechaza con un `Error`: rechaza con un `string`
 * (`"Error getting userMedia, error = NotAllowedError: Permission denied"` o
 * `"Error getting userMedia, error = NotReadableError: Could not start video
 * source"`), así que `error.name` llega `undefined`. Para traducir el fallo hay
 * que buscar el nombre estándar DENTRO del texto.
 */
export const STANDARD_CAMERA_ERROR_NAMES = Object.freeze([
  'NotAllowedError',
  'PermissionDeniedError',
  'SecurityError',
  'NotReadableError',
  'TrackStartError',
  'NotFoundError',
  'DevicesNotFoundError',
  'OverconstrainedError',
  'ConstraintNotSatisfiedError',
  'AbortError',
  'TimeoutError',
]);

/** Nombres que `html5-qrcode` produce con SU propio código (no los del navegador). */
export const CAMERA_LIBRARY_ERROR_NAMES = Object.freeze({
  /** `cameraStreamingNotSupported()`: el navegador no puede abrir vídeo. */
  unsupported: 'CameraStreamingNotSupported',
  /** `createVideoConstraints()` rechazó los constraints antes de abrir nada. */
  invalidConstraints: 'InvalidVideoConstraints',
  /** `videoConstraints should be defined` (configuración interna incompleta). */
  missingConstraints: 'VideoConstraintsUndefined',
});

/**
 * Normaliza el fallo de `getUserMedia`/`html5-qrcode` a `{ name, message }`.
 *
 * Acepta tres formas reales:
 *   1. `Error`/`DOMException` con `name` estándar → se usa tal cual.
 *   2. `string` de `html5-qrcode` → se extrae el nombre estándar del texto.
 *   3. `string` propio de la librería → se devuelve un nombre legible
 *      (`CameraStreamingNotSupported`, `InvalidVideoConstraints`…), porque el
 *      nombre estándar sería mentira ("no hay cámara" cuando el problema es
 *      la configuración que se le pidió).
 *
 * No recorta ni traduce el texto: `message` solo se usa para diagnóstico y
 * nunca se pinta en pantalla (A-015).
 *
 * @param {unknown} error
 * @returns {{name: string, message: string}}
 */
export function parseCameraError(error) {
  if (error && typeof error === 'object') {
    const name = typeof error.name === 'string' ? error.name : '';
    // Un `DOMException`/`Error` con nombre estándar es la fuente más fiable.
    if (name) return { name, message: String(error.message ?? '') };
  }

  const texto = typeof error === 'string'
    ? error
    : String(error?.message ?? error ?? '');
  // Coincidencia COMPLETA con límite de palabra: `'DevicesNotFoundError'`
  // contiene `'NotFoundError'`, así que `includes()` elegiría el nombre corto.
  const encontrado = STANDARD_CAMERA_ERROR_NAMES.find((name) => new RegExp(`\\b${name}\\b`).test(texto));
  if (encontrado) return { name: encontrado, message: texto };

  if (/camera streaming not supported|mediaDevices not supported/i.test(texto)) {
    return { name: CAMERA_LIBRARY_ERROR_NAMES.unsupported, message: texto };
  }
  // Los mensajes propios de `createVideoConstraints()` se comprueban ANTES del
  // respaldo por palabras clave: contienen `facingMode`/`deviceId` como parte
  // del texto ("Only 'facingMode' and 'deviceId' are supported..."), y aun así
  // el fallo es de configuración, no del navegador.
  if (/only 'facingMode' and 'deviceId'|should have exactly 1 key|cameraIdOrConfig|videoConstraints should be defined/i.test(texto)) {
    return { name: CAMERA_LIBRARY_ERROR_NAMES.invalidConstraints, message: texto };
  }
  if (/invalid 'facingMode'|invalid type of 'deviceId'|should be string or object with/i.test(texto)) {
    return { name: CAMERA_LIBRARY_ERROR_NAMES.invalidConstraints, message: texto };
  }
  return { name: '', message: texto };
}

/**
 * Título corto para la pantalla de escaneo (el mensaje largo va debajo).
 * @param {string} nombre `error.name`, ya normalizado con `parseCameraError()`
 */
export function cameraErrorTitle(nombre = '') {
  switch (nombre) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Falta el permiso de cámara';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'La cámara no está disponible';
    case 'NotFoundError':
      return 'No se encontró ninguna cámara';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'La cámara no admite esta configuración';
    case 'AbortError':
    case 'TimeoutError':
      return 'La cámara no respondió';
    default:
      return 'No se pudo abrir la cámara';
  }
}

/**
 * Palabras que indican cámara INTEGRADA en el equipo.
 * Se comparan en minúsculas contra la etiqueta del dispositivo.
 */
export const INTEGRATED_HINTS = Object.freeze([
  'integrated', 'built-in', 'builtin', 'internal', 'interna', 'integrada',
  'facetime', 'front', 'frontal', 'webcam', 'hd webcam', 'user facing',
  'intel', 'realtek', 'ir camera', 'cámara hd',
]);

/**
 * Palabras que indican cámara VIRTUAL, EXTERNA o de software (que suele ser
 * una cámara de teléfono usada como webcam, o un capturador).
 * Se usan para DESCARTAR esos dispositivos en la elección automática.
 */
export const EXTERNAL_HINTS = Object.freeze([
  'obs', 'virtual', 'droidcam', 'iriun', 'epoccam', 'ndi', 'snap camera',
  'manycam', 'xsplit', 'usb', 'external', 'externa', 'capture', 'capturadora',
  'elgato', 'cam link', 'stream', 'dummy', 'e2esoft', 'ivcam', 'camo',
]);

/**
 * Indica si una etiqueta corresponde a una cámara integrada.
 * @param {string} label
 * @returns {boolean}
 */
function looksIntegrated(label) {
  const text = String(label ?? '').toLowerCase();
  return INTEGRATED_HINTS.some((hint) => text.includes(hint));
}

/**
 * Indica si una etiqueta corresponde a una cámara virtual o externa.
 * @param {string} label
 * @returns {boolean}
 */
function looksExternal(label) {
  const text = String(label ?? '').toLowerCase();
  return EXTERNAL_HINTS.some((hint) => text.includes(hint));
}

/**
 * Indica si la lista de cámaras aún NO tiene etiquetas reales.
 *
 * Sin permiso concedido, `enumerateDevices()` devuelve entradas con
 * `label === ''`; `listCameras()` las rellena con «Cámara N». Mientras eso
 * ocurra no se puede confiar en ningún `deviceId` para elegir cámara.
 *
 * @param {Array<{label?: string}>} cameras
 * @returns {boolean}
 */
export function camerasWithoutLabels(cameras) {
  if (!Array.isArray(cameras) || cameras.length === 0) return false;
  return cameras.every((camera) => !camera?.label || /^Cámara \d+$/.test(camera.label));
}

/**
 * Indica si una etiqueta corresponde a una cámara CONTRAPLANO (trasera).
 * Español e inglés, tal como las nombran Android/iOS/Windows.
 * @param {string} label
 * @returns {boolean}
 */
export function isBackCameraLabel(label) {
  const text = String(label ?? '').toLowerCase();
  return /trasera|posterior|back|rear|environment|contrap|wide|wide\s*angle|ultra\s*wide/.test(text);
}

/**
 * Indica si una etiqueta corresponde a una cámara FRONTAL (delantera).
 * @param {string} label
 * @returns {boolean}
 */
export function isFrontCameraLabel(label) {
  const text = String(label ?? '').toLowerCase();
  return /frontal|delantera|front|facetime|user|selfie/.test(text);
}

/**
 * Sensores AUXILIARES que NO deben ganar a la cámara principal.
 *
 * Android expone a veces la cámara macro, de profundidad (depth),
 * infrarrojos (IR), de la pantalla, de autofoco triple o un blanco y negro
 * como entradas `videoinput` adicionales. Abrirlas con `facingMode` da una
 * imagen inservible para leer un QR.
 */
export const AUXILIARY_CAMERA_HINTS = Object.freeze([
  'macro', 'depth', 'ir ', 'infrared', 'true depth', 'truedepth',
  'screen', 'display stream', 'virtual', 'stereo', 'mono', 'bw camera',
  'monochrome', 'tof', 'structured light', 'aux', 'secondary',
]);

/**
 * ¿Es un sensor auxiliar (macro/depth/IR…) en lugar de la cámara principal?
 * @param {string} label
 * @returns {boolean}
 */
export function isAuxiliaryCameraLabel(label) {
  const text = String(label ?? '').toLowerCase();
  return AUXILIARY_CAMERA_HINTS.some((hint) => text.includes(hint));
}

/**
 * Elige, de una lista, la cámara de la cara pedida.
 *
 * Prioridad: etiqueta de la cara concreta y principal > `facingMode`
 * declarado > primera que no sea auxiliar ni externa. Nunca elige un sensor
 * auxiliar si hay alternativa.
 *
 * @param {Array<{deviceId: string, label?: string, facingMode?: string}>} list
 * @param {'user'|'environment'} facing
 * @param {boolean} isMobile
 * @returns {{deviceId: string, label: string, source: 'auto', reason: string}|null}
 */
export function pickCameraByFacing(list, facing, isMobile = true) {
  const candidatas = (Array.isArray(list) ? list : [])
    .filter((device) => device && device.deviceId)
    .filter((device) => !looksExternal(device.label))
    .filter((device) => !isAuxiliaryCameraLabel(device.label));
  if (candidatas.length === 0) return null;

  const coincideEtiqueta = facing === 'environment' ? isBackCameraLabel : isFrontCameraLabel;
  const porEtiqueta = candidatas.find((device) => coincideEtiqueta(device.label));
  if (porEtiqueta) {
    return {
      deviceId: porEtiqueta.deviceId,
      label: porEtiqueta.label || (facing === 'environment' ? 'Cámara trasera' : 'Cámara frontal'),
      source: 'auto',
      reason: facing === 'environment' ? 'trasera' : 'frontal',
    };
  }
  const porFacingMode = candidatas.find((device) => device.facingMode === facing);
  if (porFacingMode) {
    return {
      deviceId: porFacingMode.deviceId,
      label: porFacingMode.label || (facing === 'environment' ? 'Cámara trasera' : 'Cámara frontal'),
      source: 'auto',
      reason: facing === 'environment' ? 'trasera-por-facingMode' : 'frontal-por-facingMode',
    };
  }
  // Último recurso: en móvil, la primera válida (sirve más un QR legible que
  // un mensaje de error).
  if (!isMobile) return null;
  return {
    deviceId: candidatas[0].deviceId,
    label: candidatas[0].label || 'Cámara',
    source: 'auto',
    reason: 'primera-no-externa',
  };
}

/**
 * Elige la cámara que debe usarse en este dispositivo (SIEMPRE automático).
 *
 * Orden de decisión:
 *   1. Si la preferencia guardada existe en la lista, se usa (deviceId exacto).
 *      Es la única elección manual: el selector `#camera-select`
 *      («Usar cámara automática» la borra). Si ya no existe (ids que cambian al
 *      borrar datos o al desconectar un USB) se ignora sin error.
 *   2. Elección automática por plataforma, sin sensores auxiliares
 *      (macro/depth/IR) ni cámaras virtuales/externas:
 *      · teléfono → la TRASERA principal (`environment`); si no hay, la frontal.
 *      · tablet   → la frontal (`user`); si no hay, la trasera.
 *      · PC       → la integrada; si no hay, la primera válida.
 *   3. Si no hay ninguna cámara, `deviceId` vacío y el navegador decide.
 *
 * @param {Array<{deviceId: string, label?: string, facingMode?: string}>} devices
 * @param {'phone'|'tablet'|'desktop'} platform
 * @param {string} savedDeviceId
 * @returns {{deviceId: string, label: string, source: 'saved'|'auto'|'fallback', reason: string}}
 */
export function chooseCamera(devices, platform, savedDeviceId = '') {
  const list = Array.isArray(devices) ? devices.filter((item) => item && item.deviceId) : [];

  if (list.length === 0) {
    return { deviceId: '', label: '', source: 'fallback', reason: 'sin-camaras' };
  }

  // 1) Preferencia guardada, solo si sigue existiendo.
  if (savedDeviceId) {
    const saved = list.find((device) => device.deviceId === savedDeviceId);
    if (saved) {
      return {
        deviceId: saved.deviceId,
        label: saved.label || 'Cámara guardada',
        source: 'saved',
        reason: 'preferencia-del-dispositivo',
      };
    }
    // La guardada ya no existe: se ignora sin mostrar error.
  }

  /** Candidatas que no son virtuales ni externas ni sensores auxiliares. */
  const notExternal = list
    .filter((device) => !looksExternal(device.label))
    .filter((device) => !isAuxiliaryCameraLabel(device.label));
  const isMobile = platform === 'phone' || platform === 'tablet';

  // 2a) Móvil: la cara por defecto de la plataforma y la contraria como
  //     respaldo automático (teléfono → trasera; tablet → frontal). La etiqueta
  //     («trasera/posterior/back/rear» vs «frontal/delantera/front») y el
  //     `facingMode` se reconocen en español e inglés.
  if (isMobile) {
    const preferida = defaultFacingForPlatform(platform);
    const respaldo = preferida === 'environment' ? 'user' : 'environment';
    const elegida = pickCameraByFacing(notExternal, preferida, true)
      ?? pickCameraByFacing(notExternal, respaldo, true);
    if (elegida) return elegida;
  } else {
    // 2b) PC: cámara integrada por etiqueta.
    const integrated = notExternal.find((device) => looksIntegrated(device.label));
    if (integrated) {
      return {
        deviceId: integrated.deviceId,
        label: integrated.label || 'Cámara integrada',
        source: 'auto',
        reason: 'integrada',
      };
    }
  }

  // 3) Sin pistas claras: la primera que no sea virtual/externa.
  if (notExternal.length > 0) {
    return {
      deviceId: notExternal[0].deviceId,
      label: notExternal[0].label || 'Cámara',
      source: 'auto',
      reason: isMobile ? 'primera-no-externa' : 'primera-no-externa',
    };
  }

  // 4) Todas parecen virtuales/externas: se usa la predeterminada del sistema
  //    (deviceId vacío) para no dejar el kiosco sin cámara.
  return { deviceId: '', label: '', source: 'fallback', reason: 'solo-virtuales-o-externas' };
}

/**
 * Errores en los que NINGUNA otra configuración de cámara va a ayudar:
 * permiso/seguridad y hardware bloqueado por otra aplicación o por el sistema.
 * Con ellos la cascada de constraints se corta al instante.
 */
export const FATAL_CAMERA_ERRORS = Object.freeze([
  'NotAllowedError',
  'PermissionDeniedError',
  'SecurityError',
  'NotReadableError',
  'TrackStartError',
]);

/**
 * ¿Debe detenerse la cascada de constraints con este fallo?
 *
 * `html5-qrcode` rechaza con texto: normaliza siempre con `parseCameraError()`
 * antes de preguntar, o un permiso denegado se reintentaría tres veces con
 * mensajes genéricos.
 *
 * @param {string} nombre `error.name` ya normalizado
 * @returns {boolean}
 */
export function isFatalCameraError(nombre) {
  return FATAL_CAMERA_ERRORS.includes(nombre);
}

/**
 * Traduce el error de getUserMedia a un mensaje claro.
 *
 * Acepta tanto un `DOMException` del navegador como el `string` que rechaza
 * `html5-qrcode`: en ambos casos se normaliza con `parseCameraError()` para no
 * caer siempre en el mensaje genérico de `CAMERA_ERRORS.unknown`.
 *
 * @param {unknown} error
 * @returns {string}
 */
export function cameraErrorMessage(error) {
  const { name } = parseCameraError(error);
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return CAMERA_ERRORS.denied;
    // `html5-qrcode` deja de soportar vídeo cuando el navegador no expone
    // `mediaDevices` o el contexto no es seguro: mismo consejo que `unsupported`.
    case 'CameraStreamingNotSupported':
      return CAMERA_ERRORS.unsupported;
    case 'SecurityError':
      return CAMERA_ERRORS.security;
    case 'NotReadableError':
    case 'TrackStartError':
      return CAMERA_ERRORS.notReadable;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'NoCameraFound':
      return CAMERA_ERRORS.notFound;
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return CAMERA_ERRORS.overconstrained;
    case 'AbortError':
      return CAMERA_ERRORS.aborted;
    case 'TimeoutError':
      return CAMERA_ERRORS.timeout;
    default:
      // Con `typeof`: este módulo se importa también fuera del navegador
      // (vitest) y `window` no existe allí.
      if (typeof window !== 'undefined' && window.isSecureContext === false) return CAMERA_ERRORS.insecure;
      if (!navigator.mediaDevices?.getUserMedia) return CAMERA_ERRORS.unsupported;
      return CAMERA_ERRORS.unknown;
  }
}

/** Indica si el contexto permite usar la cámara. */
export function isCameraSupported() {
  const secure = typeof window === 'undefined' || window.isSecureContext !== false;
  return Boolean(navigator.mediaDevices?.getUserMedia) && secure;
}

/**
 * Máscara para el listado incompleto de dispositivos.
 *
 * `listCameras()` pide permiso con un stream momentáneo cuando aún no hay
 * etiquetas. Eso funciona en escritorio, pero en Android (Camera2 HAL) abrir y
 * cerrar un stream para reabrir la cámara un instante después produce
 * `NotReadableError`. El kiosco pasa `allowPermissionPrompt: false` para usar
 * `facingMode` primero y refrescar las etiquetas DESPUÉS de abrir la cámara.
 * Se mantiene como opción (no como cambio de firma) para no romper llamadas.
 *
 * @typedef {{requestPermission?: boolean, allowPermissionPrompt?: boolean}} ListCamerasOptions
 */

/**
 * Lista las cámaras disponibles.
 *
 * Las etiquetas solo existen DESPUÉS de conceder el permiso, así que si aún no
 * hay etiquetas se pide permiso primero y luego se vuelve a enumerar.
 * @param {ListCamerasOptions} options
 * @returns {Promise<Array<{deviceId: string, label: string, facingMode: string}>>}
 */
export async function listCameras({ requestPermission = true, allowPermissionPrompt = true } = {}) {
  if (!navigator.mediaDevices?.enumerateDevices) return [];

  /** Lee y normaliza la lista de entradas de vídeo. */
  const read = async () => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'videoinput')
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Cámara ${index + 1}`,
        // `facingMode` no está en enumerateDevices; se deduce de la etiqueta
        // (español e inglés, como la nombran Android/iOS/Windows).
        facingMode: isFrontCameraLabel(device.label) ? 'user'
          : isBackCameraLabel(device.label) ? 'environment' : '',
      }));
  };

  try {
    let cameras = await read();
    const withoutLabels = cameras.length > 0 && cameras.every((camera) => camera.label.startsWith('Cámara '));
    if (requestPermission && allowPermissionPrompt && withoutLabels) {
      // Pedir permiso desbloquea los nombres reales.
      await requestCameraPermission();
      cameras = await read();
    }
    return cameras;
  } catch {
    return [];
  }
}

/**
 * Pide permiso de cámara (y lo libera enseguida) para poder enumerar
 * etiquetas reales. No lanza: si el usuario lo niega, se sigue sin etiquetas.
 */
export async function requestCameraPermission() {
  if (!isCameraSupported()) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stopStream(stream);
    return true;
  } catch {
    return false;
  }
}

/** Detiene todas las pistas de un stream (siempre se llama al cambiar). */
export function stopStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => track.stop());
  } catch {
    // Stream ya cerrado.
  }
}

/** Espera corta (sin `setTimeout` de más) para que el sistema libere el hardware. */
export const CAMERA_RELEASE_DELAY_MS = 150;

/**
 * Pausa breve tras cerrar una cámara antes de reabrirla.
 *
 * En Android (Camera2 HAL) cerrar y reabrir en el mismo instante devuelve
 * `NotReadableError`. `stop()` de `html5-qrcode` para la pista y elimina el
 * `<video>`, pero el HAL tarda unos milisegundos en darla por libre.
 *
 * @param {number} [ms]
 * @returns {Promise<void>}
 */
export function waitForCameraRelease(ms = CAMERA_RELEASE_DELAY_MS) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Detiene TODAS las pistas de vídeo de un elemento (por ejemplo `#qr-reader`).
 *
 * Se usa al cerrar el escáner y entre intentos de la cascada: cuando
 * `html5-qrcode` falla DESPUÉS de abrir el stream (por ejemplo al aplicar
 * `aspectRatio`) no cierra su `MediaStream`, y el vídeo sigue asignado al
 * elemento. Sin este barrido, la cámara física queda bloqueada para el
 * siguiente intento hasta recargar la página.
 *
 * @param {ParentNode|null|undefined} contenedor
 * @returns {number} número de pistas detenidas
 */
export function stopVideoTracksIn(contenedor) {
  if (!contenedor?.querySelectorAll) return 0;
  let detenidas = 0;
  contenedor.querySelectorAll('video').forEach((video) => {
    const stream = video.srcObject;
    if (stream?.getTracks) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Pista ya terminada.
        }
        detenidas += 1;
      });
    }
    try {
      video.srcObject = null;
    } catch {
      // Elemento ya separado del documento.
    }
  });
  return detenidas;
}

/**
 * Detecta el tipo de plataforma.
 *
 * Reglas (en este orden), pensadas para no confundir un teléfono tumbado con
 * una tablet ni un iPad moderno con un Mac:
 *   1. `Android` con `Mobile`, `iPhone` o `iPod` → **`'phone'`** SIEMPRE, aunque
 *      `screen.width` supere 768 px. Un teléfono en horizontal declara
 *      800–915 px de ancho y antes se clasificaba como tablet (abría la
 *      cámara frontal en vez de la trasera).
 *   2. `iPad`, `Tablet`, `Android` sin `Mobile`, o UA de macOS (`Macintosh`)
 *      con `maxTouchPoints > 1` (iPadOS 13+ se presenta como Mac) → **`'tablet'`**.
 *   3. Resto → **`'desktop'`**.
 *
 * @param {{userAgent?: string, screenWidth?: number, maxTouchPoints?: number}} [hints]
 * @returns {'phone'|'tablet'|'desktop'}
 */
export function detectPlatform(hints = {}) {
  const userAgent = hints.userAgent
    ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const width = hints.screenWidth
    ?? (typeof window !== 'undefined' ? window.screen?.width ?? 1920 : 1920);
  const touchPoints = hints.maxTouchPoints
    ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);

  // 1) Teléfonos: el UA manda sobre el ancho (en horizontal supera 768 px).
  if (/iPhone|iPod/i.test(userAgent)) return 'phone';
  if (/Android/i.test(userAgent) && /Mobile/i.test(userAgent)) return 'phone';

  // 2) iPadOS 13+ se presenta como Mac: un Mac CON pantalla táctil es un iPad.
  //    Se comprueba antes que el resto para no confundirlo con escritorio.
  if (/Macintosh|Mac OS X/i.test(userAgent) && !/iPhone|iPad/i.test(userAgent)) {
    return touchPoints > 1 ? 'tablet' : 'desktop';
  }

  // 3) Tablets: iPad o «Tablet» como PALABRA («tablet PC» de escritorio no
  //    cuenta), y Android sin «Mobile» (los tablets Android no lo llevan).
  if (/iPad/i.test(userAgent)) return 'tablet';
  if (/\bTablet\b/i.test(userAgent)) return 'tablet';
  if (/Android/i.test(userAgent)) return 'tablet';

  // 4) Otro UA móvil sin pistas (navegador raro con «Mobile»): por tamaño.
  if (/Mobile/i.test(userAgent)) return width >= 768 ? 'tablet' : 'phone';
  return 'desktop';
}

/**
 * Cara de cámara que se abre por defecto en cada plataforma.
 *
 *   · `'phone'`   → `'environment'` (trasera: enfoca el QR, no al usuario).
 *   · `'desktop'` → `'user'` (la integrada/frontal del equipo).
 *   · `'tablet'`  → `'user'` (kiosco de mostrador frente al usuario).
 *
 * La tablet NO depende de una sola cara: `cameraConstraintChain()` pone esta
 * cara primero y la contraria después, así que si la tablet no tiene frontal
 * (o falla) se abre la trasera en automático, sin botón «Voltear». El
 * `deviceId` elegido en `#camera-select` va por delante de ambas cuando
 * existen etiquetas reales.
 *
 * @param {'phone'|'tablet'|'desktop'} platform
 * @returns {'user'|'environment'}
 */
export function defaultFacingForPlatform(platform) {
  return platform === 'phone' ? 'environment' : 'user';
}

/** Lado mínimo y máximo del recuadro del QR (px de CSS). */
export const QRBOX_MIN_PX = 50;
export const QRBOX_MAX_PX = 300;

/**
 * Recuadro del QR proporcional al visor (función de `qrbox` de html5-qrcode).
 *
 * Un valor fijo (`250`) desborda `.scanner__frame` en teléfonos de 320–360 px
 * y en horizontal, donde el marco mide ~`45dvh`/`52dvh` (menos de 250 px): el
 * recuadro salía fuera del vídeo y el QR real podía quedar bajo la sombra.
 * Se usa el 70 % del lado MENOR, con el mínimo de la librería (50 px) y un
 * máximo sensato para tablets.
 *
 * @param {number} viewfinderWidth
 * @param {number} viewfinderHeight
 * @returns {{width: number, height: number}}
 */
export function calcularQrbox(viewfinderWidth, viewfinderHeight) {
  const ancho = Number(viewfinderWidth);
  const alto = Number(viewfinderHeight);
  // `Number(undefined)` es `NaN`: el lado ausente cae al máximo, que se acota
  // después con el mínimo de la librería. Con ambos lados conocidos manda el
  // MENOR (en horizontal el alto es lo que aprieta).
  const anchoValido = Number.isFinite(ancho) && ancho > 0 ? ancho : Infinity;
  const altoValido = Number.isFinite(alto) && alto > 0 ? alto : Infinity;
  const ladoMenor = Math.min(anchoValido, altoValido);
  const lado = Math.round(Math.min(
    QRBOX_MAX_PX,
    Math.max(QRBOX_MIN_PX, (Number.isFinite(ladoMenor) ? ladoMenor : QRBOX_MAX_PX) * 0.7),
  ));
  return { width: lado, height: lado };
}

/**
 * Configuraciones de cámara EN CASCADA para `html5-qrcode`.
 *
 * IMPORTANTE — contrato de la librería: `Html5Qrcode.start()` acepta como
 * `cameraIdOrConfig` UN `deviceId` o UN `facingMode`
 * (`createVideoConstraints()`), y rechaza con texto todo lo demás. Por eso la
 * cadena NUNCA incluye `{ video: true }`: esa forma se rechazaría de forma
 * síncrona y taparía el error real de `getUserMedia`. Tampoco repite
 * `facingMode` dos veces.
 *
 * Orden:
 *   1. `deviceId` exacto, SI viene informado. `startScanner()` solo lo manda
 *      cuando ya hay etiquetas reales (permiso concedido) o preferencia
 *      guardada, y entonces es la cámara elegida en `#camera-select` /
 *      `chooseCamera()`: va PRIMERO o `facingMode` abriría otra cámara y el
 *      `deviceId` nunca se alcanzaría (se ignoraban el selector y el filtrado
 *      de sensores auxiliares).
 *   2. `facingMode` preferido: `defaultFacingForPlatform(platform)` — `environment`
 *      en teléfono (trasera) y `user` en PC/tablet (frontal). Es lo único que
 *      puede pedir el permiso en un único `getUserMedia` cuando aún no hay
 *      etiquetas, y la tablet cae en automático a la cara contraria si no hay
 *      frontal.
 *   3. El otro `facingMode` (trasera ↔ frontal) como respaldo automático.
 *
 * @param {{deviceId?: string, facingMode?: string}} preferences
 * @returns {Array<{facingMode?: string, deviceId?: {exact: string}}>}
 */
export function cameraConstraintChain(preferences = {}) {
  const preferred = preferences.facingMode === 'environment' ? 'environment' : 'user';
  const alternative = preferred === 'environment' ? 'user' : 'environment';
  const chain = [];
  if (preferences.deviceId) chain.push({ deviceId: { exact: preferences.deviceId } });
  chain.push({ facingMode: preferred }, { facingMode: alternative });
  return chain;
}

/**
 * Construye los constraints de la cámara respetando el `deviceId` elegido.
 * Mantenido por compatibilidad: equivale al primer eslabón de la cadena.
 * @param {string} deviceId
 */
export function cameraConstraints(deviceId = '') {
  if (deviceId) return { deviceId: { exact: deviceId } };
  return { facingMode: 'user' };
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
