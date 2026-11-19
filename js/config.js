/**
 * Constantes globales del Sistema de Control de Asistencia HEPA.
 *
 * Todo lo que cambia entre instalaciones (nombre comercial, zona horaria,
 * tiempos de anti-duplicado, formatos de código) vive SOLO aquí.
 */

/** Nombre comercial que se muestra en la interfaz y en los reportes. */
export const APP_NAME = 'Refaccionarias HEPA';
export const APP_TITLE = 'Sistema de Control de Asistencia HEPA';
export const APP_SHORT_NAME = 'HEPA Asistencia';

import { versionVisible } from './utils/version.js';

/**
 * Versión de la aplicación, inyectada en el build (`scripts/build.mjs` toma
 * `package.json`). Se muestra en el aviso de actualización (A-043) y en la
 * pantalla de diagnóstico (A-044).
 */
export const APP_VERSION = import.meta.env?.VITE_APP_VERSION ?? 'desarrollo';

/** Commit corto del build (lo inyecta `scripts/build.mjs`). */
export const APP_COMMIT = import.meta.env?.VITE_APP_COMMIT ?? '';

/** Fecha del build en ISO 8601 (la inyecta `scripts/build.mjs`). */
export const APP_BUILD_DATE = import.meta.env?.VITE_APP_BUILD_DATE ?? '';

/**
 * Texto de la versión visible: `1.0.1 · a1b2c3d · 2026-11-18`.
 * Sin datos personales: sirve para saber qué versión corre cada dispositivo.
 */
export const VERSION_LABEL = versionVisible({
  version: APP_VERSION,
  commit: APP_COMMIT,
  builtAt: APP_BUILD_DATE,
});

/**
 * Proyecto de Firebase de PRODUCCIÓN.
 *
 * El proyecto de los emuladores (`demo-hepa`) NO se declara aquí: se define
 * solo en tiempo de build en `js/firebase.js` cuando `VITE_USE_EMULATORS` es
 * `true`. Así un build de producción no contiene ninguna referencia al modo
 * de pruebas (lo verifica `scripts/build.mjs`).
 */
export const FIREBASE_PROJECT_ID = 'asistenciabecarioshepa';

/** Zona horaria de respaldo del negocio (UTC−6, sin horario de verano). */
const DEFAULT_TIME_ZONE = 'America/Mexico_City';

/**
 * Zona horaria única de la aplicación (IANA), configurable SOLO aquí.
 *
 * Las fechas se almacenan en UTC o como epoch milisegundos; esta zona se usa
 * para calcular `dayKey`, mostrar horas en pantalla, filtrar por día y generar
 * reportes. NUNCA se usa la zona del dispositivo: la tablet podría estar
 * configurada en otra zona (o con el reloj y la zona mal).
 *
 * Se puede sustituir en el build con `VITE_TIME_ZONE`, pero solo si es una
 * zona IANA válida; si no lo es, se usa la de respaldo y el diagnóstico lo
 * muestra (`js/utils/diagnostics.js`).
 */
const envTimeZone = String(import.meta.env?.VITE_TIME_ZONE ?? '').trim();
export const TIME_ZONE = isValidTimeZone(envTimeZone) ? envTimeZone : DEFAULT_TIME_ZONE;
export const LOCALE = 'es-MX';

/**
 * ¿Es una zona IANA que este navegador reconoce?
 * @param {string} zone
 * @returns {boolean}
 */
export function isValidTimeZone(zone) {
  if (!zone || typeof zone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks disponibles. `id` es el valor que se guarda en Firestore y NUNCA
 * se traduce; `label`/`toast` son los textos de la interfaz.
 */
export const ACTIONS = Object.freeze({
  ENTRADA: {
    id: 'ENTRADA',
    label: 'Entrada',
    toast: 'Entrada registrada',
    icon: 'log-in',
    tone: 'entrada',
  },
  COMIDA_SALIDA: {
    id: 'COMIDA_SALIDA',
    label: 'A Comer',
    toast: 'Salida a comer registrada',
    icon: 'utensils',
    tone: 'comida',
  },
  COMIDA_REGRESO: {
    id: 'COMIDA_REGRESO',
    label: 'Regreso',
    toast: 'Regreso de comida registrado',
    icon: 'undo',
    tone: 'regreso',
  },
  SALIDA: {
    id: 'SALIDA',
    label: 'Salida',
    toast: 'Salida final registrada',
    icon: 'log-out',
    tone: 'salida',
  },
});

/** Orden en el que se pintan los botones de check. */
export const ACTION_ORDER = Object.freeze([
  ACTIONS.ENTRADA.id,
  ACTIONS.COMIDA_SALIDA.id,
  ACTIONS.COMIDA_REGRESO.id,
  ACTIONS.SALIDA.id,
]);

/** Lista de ids válidos, útil para validaciones. */
export const ACTION_IDS = ACTION_ORDER;

/**
 * Origen de un registro de asistencia.
 * - `qr`      → lectura del código QR con la cámara.
 * - `manual`  → captura del código en la pantalla táctil / teclado.
 */
export const ORIGINS = Object.freeze({
  QR: 'qr',
  MANUAL: 'manual',
});

/** Estado de sincronización de un registro. */
export const SYNC_STATUS = Object.freeze({
  SYNCED: 'synced',
  PENDING: 'pending',
});

/** Formatos y validaciones de los códigos personales. */
export const CODE_RULES = Object.freeze({
  /** Ejemplo que se muestra al administrador en el placeholder. */
  example: 'HEPA-001',
  /**
   * Patrón aceptado: solo letras, números y guiones.
   * Rechaza "/" y cualquier otro carácter porque el código es el id del
   * documento en Firestore y no puede contener barras.
   */
  pattern: /^[A-Z0-9][A-Z0-9-]{1,19}$/,
  patternHint: 'Usa de 2 a 20 caracteres: letras, números o guiones. Ej. HEPA-001',
  minLength: 2,
  maxLength: 20,
});

/** Reglas de captura en la pantalla de registro manual por código. */
export const MANUAL_ENTRY = Object.freeze({
  /** Longitud máxima del código que se puede teclear en el kiosco. */
  maxCodeLength: 20,
  /** Segundos que la confirmación permanece en pantalla. */
  autoClearSeconds: 5,
  /**
   * Segundos de inactividad tras los cuales el kiosco borra el código y
   * vuelve al inicio (privacidad en pantalla pública).
   */
  idleResetSeconds: 15,
  /** Intentos fallidos permitidos antes del bloqueo temporal. */
  maxFailedAttempts: 5,
  /** Duración del bloqueo temporal, en segundos. */
  lockoutSeconds: 60,
  /** Segundos dentro de los cuales un segundo check idéntico se rechaza. */
  duplicateWindowSeconds: 60,
});

/**
 * Desfase máximo (ms) tolerado entre `ts` (servidor) y `clientTs` (dispositivo)
 * antes de marcar un registro nuevo como «Hora del dispositivo con desfase».
 * Por encima de 5 minutos, la hora del dispositivo no es fiable.
 */
export const CLOCK_DRIFT_FLAG_MS = 5 * 60 * 1000;

/** Roles de aplicación (se aplicarán con custom claims en la Fase 5). */
export const ROLES = Object.freeze({
  ADMIN: 'admin',
  SUPERVISOR: 'supervisor',
  KIOSCO: 'kiosco',
});

/** Claves de almacenamiento local propias de la app. */
export const STORAGE_KEYS = Object.freeze({
  deviceId: 'hepa.deviceId',
  /** Registro de estado de los envíos (pending / synced / rejected). */
  pendingLogs: 'hepa.pendingLogs',
  theme: 'hepa.theme',
  /** Índice mínimo del kiosco para validar códigos sin red. */
  kioskIndex: 'hepa.kioskIndex',
  /** Contadores de seguridad: intentos fallidos, bloqueo y anti-duplicado. */
  counters: 'hepa.counters',
  /** Cámara elegida por el dispositivo. */
  cameraId: 'hepa.cameraId',
  /** Último desfase de reloj medido contra el servidor (A-016). */
  clockOffset: 'hepa.clockOffset',
  /** Marca de la última carga del índice (caducidad de 30 días). */
  kioskIndexLoadedAt: 'hepa.kioskIndexLoadedAt',
  /** 1.0.1: última comprobación de la versión publicada (aviso cada 24 h). */
  lastVersionCheck: 'hepa.lastVersionCheck',
  /** 1.0.1: versión publicada vista por última vez (solo comparación local). */
  publishedVersion: 'hepa.publishedVersion',
});

/**
 * Sesión de administración en una tablet compartida (A-004).
 * El panel se cierra solo tras un rato sin usar el TECLADO, con un aviso
 * previo que permite seguir.
 */
export const SESSION = Object.freeze({
  /** Minutos sin teclear tras los cuales se cierra la sesión del panel. */
  idleLogoutMinutes: 10,
  /** Segundos de aviso antes de cerrar (con botón para seguir). */
  warningSeconds: 60,
});

/**
 * Caducidad del índice local del kiosco (A-042): pasados estos días sin
 * poder refrescarlo con red, se deja de usar y se pide conexión.
 */
export const KIOSK_INDEX_MAX_AGE_DAYS = 30;

/**
 * Parámetros de la cola offline y de la sincronización.
 * Cambiar aquí afecta a toda la aplicación.
 */
export const OFFLINE = Object.freeze({
  /**
   * Segundos que se espera la confirmación del servidor antes de marcar un
   * envío como rechazado (respaldo para envíos que quedaron colgados).
   */
  rejectionWindowSeconds: 90,
  /** Intervalo de comprobación de la cola mientras la app está abierta. */
  syncIntervalSeconds: 30,
  /** Máximo de envíos que se conservan en el registro local. */
  maxEntries: 500,
  /** Días que se conservan los envíos sincronizados en el registro local. */
  syncedRetentionDays: 7,
});

/** Colecciones de Firestore (las rutas reales se resuelven en paths.js). */
export const COLLECTIONS = Object.freeze({
  people: 'employees',
  attendanceLogs: 'attendance_logs',
  permits: 'permisos',
  leaves: 'incapacidades',
  audit: 'audit_log',
  settings: 'settings',
});

/**
 * Documento del índice mínimo del kiosco (Fase 3): permite validar códigos
 * sin conexión y sin descargar la colección completa de personas.
 */
export const KIOSK_INDEX_DOC = 'kiosk_index';

/** Mensajes de interfaz reutilizados. */
export const MESSAGES = Object.freeze({
  genericError: 'Ocurrió un error inesperado. Intenta de nuevo.',
  offline: 'Sin conexión. El registro se guardará y se enviará al reconectar.',
  queuedOffline: 'Registrado sin conexión. Se enviará automáticamente.',
  /** Sin red y el código no está en el índice local del dispositivo. */
  offlineUnknownCode: 'Sin conexión: no puedo verificar este código. Inténtalo cuando vuelva la red.',
  /** El dispositivo nunca abrió la app con internet. */
  notConfiguredOffline: 'Abre la app con internet al menos una vez para configurarla.',
  saveFailed: 'No se pudo guardar el registro. Avisa al administrador.',
  notFoundCode: 'Ese código no existe. Verifícalo con el administrador.',
  inactivePerson: 'Esta persona está inactiva. Contacta al administrador.',
  duplicateCheck: 'Ya se registró esta misma acción hace un momento. Espera un minuto.',
  tooManyAttempts: 'Demasiados intentos fallidos. Intenta de nuevo en {seconds} s.',
  selectActionFirst: 'Selecciona primero el tipo de check.',
  emptyCode: 'Escribe tu código para continuar.',
  invalidCode: 'El código solo puede tener letras, números y guiones.',
  emptyFields: 'Llena todos los campos.',
  duplicateCode: 'Ese código ya existe.',
  sessionExpired: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  configError: 'Configuración incorrecta',
  /** A-016: el reloj de la tablet no coincide con el del servidor. */
  clockOutOfSync: 'Revisa la fecha y hora de la tablet y vuelve a intentarlo.',
  /** Título grande cuando el desfase supera 2 minutos (el detalle lo arma `timeSync.js`). */
  clockBlockedTitle: 'La hora de este dispositivo no es correcta',
  /** Marca local de un registro hecho con la hora sin verificar. */
  clockUnverifiedTag: 'Hora sin verificar',
  /** Aviso discreto mientras la hora no está confirmada por el servidor. */
  clockUnverifiedHint: 'La hora de este dispositivo no se ha podido confirmar con el servidor. El registro se guardará igualmente y quedará marcado como «hora sin verificar».',
  /**
   * A-016 sin dato: la comparación automática con Hosting solo funciona desde
   * el sitio publicado; en localhost no hay cabecera `Date` que comparar.
   */
  clockUnverified: 'No se pudo verificar la hora de la tablet con el servidor (esto solo funciona desde el sitio publicado). Revisa la fecha y hora manualmente.',
  /** A-027: el servidor no confirmó el envío (hoy no se puede sincronizar). */
  serverBusy: 'Guardado en este dispositivo, pendiente de enviar. Se enviará cuando el servidor lo permita.',
  /** A-008: el dispositivo desvinculado borra todo lo local. */
  deviceUnlinked: 'Dispositivo desvinculado. Se borraron los datos locales de este equipo.',
});

/* ------------------------- Entorno y configuración ------------------------- */

const env = import.meta.env ?? {};

/** Indica si la app usa los emuladores locales (constante de build). */
export const USE_EMULATORS = Boolean(__USE_EMULATORS__);

/**
 * Proyecto de los emuladores locales.
 *
 * El valor se inyecta como constante de build (`__EMULATOR_PROJECT__`), de modo
 * que en un build de producción queda `''` y el minificador elimina la rama:
 * el bundle publicado NO contiene el proyecto ni las credenciales de pruebas.
 * El prefijo `demo-` hace que Firebase lo trate como proyecto no productivo.
 */
const EMULATOR_PROJECT_ID = USE_EMULATORS ? __EMULATOR_PROJECT__ : '';

/**
 * Proyecto que la app espera para el modo en que fue construida:
 *   build de producción → solo `asistenciabecarioshepa`
 *   build con emuladores → solo el proyecto demo
 */
export const EXPECTED_PROJECT_ID = USE_EMULATORS ? EMULATOR_PROJECT_ID : FIREBASE_PROJECT_ID;

/**
 * Configuración de Firebase (valores públicos del SDK web) del proyecto de
 * PRODUCCIÓN. Los valores del modo de pruebas se construyen en `firebase.js`
 * para que este módulo —el que se carga al arrancar— no contenga ni una marca
 * del modo demo (lo verifica `scripts/build.mjs`).
 */
export const PROD_FIREBASE_CONFIG = Object.freeze({
  apiKey: env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: env.VITE_FIREBASE_APP_ID ?? '',
});

/** Clave de sitio de reCAPTCHA (App Check). Vacía = App Check desactivado. */
export const RECAPTCHA_SITE_KEY = env.VITE_RECAPTCHA_SITE_KEY ?? '';

/** Modo de App Check: `monitor` (solo registra) o `enforce` (bloquea). */
export const APP_CHECK_MODE = String(env.VITE_APP_CHECK_MODE ?? 'monitor') === 'enforce'
  ? 'enforce'
  : 'monitor';

/** Nombres de las dos instancias de Firebase. */
export const APP_NAMES = Object.freeze({ KIOSK: 'kiosk', ADMIN: 'admin' });

/**
 * Valida la configuración ANTES de cargar el SDK de Firebase.
 *
 * Vive en este módulo (y no en `firebase.js`) a propósito: es una función pura
 * sobre constantes, así el arranque del kiosco puede comprobarla sin descargar
 * el SDK de Firestore (~440 KB), que es el mayor coste del primer render.
 *
 * Un build de producción NUNCA debe conectar con los emuladores y uno de
 * emulador NUNCA debe apuntar al proyecto real.
 * @returns {{ok: boolean, problems: string[]}}
 */
export function validateConfig() {
  const problems = [];
  const configured = USE_EMULATORS ? EXPECTED_PROJECT_ID : PROD_FIREBASE_CONFIG.projectId;

  if (!configured) {
    problems.push(USE_EMULATORS
      ? 'Falta el projectId de los emuladores en este build.'
      : 'Falta VITE_FIREBASE_PROJECT_ID en el archivo .env.local.');
  } else if (configured !== EXPECTED_PROJECT_ID) {
    problems.push(
      USE_EMULATORS
        ? `Este build es de emuladores y debe usar su propio proyecto demo, pero está configurado con "${configured}".`
        : `Este build es de producción y debe usar "${FIREBASE_PROJECT_ID}", pero está configurado con "${configured}".`,
    );
  }

  if (!USE_EMULATORS) {
    if (!PROD_FIREBASE_CONFIG.apiKey) problems.push('Falta VITE_FIREBASE_API_KEY en el archivo .env.local.');
    if (!PROD_FIREBASE_CONFIG.appId) problems.push('Falta VITE_FIREBASE_APP_ID en el archivo .env.local.');
  }

  return { ok: problems.length === 0, problems };
}
