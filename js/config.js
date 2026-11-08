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

/**
 * Proyecto de Firebase de PRODUCCIÓN.
 *
 * El proyecto de los emuladores (`demo-hepa`) NO se declara aquí: se define
 * solo en tiempo de build en `js/firebase.js` cuando `VITE_USE_EMULATORS` es
 * `true`. Así un build de producción no contiene ninguna referencia al modo
 * de pruebas (lo verifica `scripts/build.mjs`).
 */
export const FIREBASE_PROJECT_ID = 'asistenciabecarioshepa';

/**
 * Zona horaria única de la aplicación (IANA).
 * Las fechas se almacenan en UTC; esta zona se usa para calcular `dayKey`,
 * mostrar horas en pantalla y generar reportes.
 */
export const TIME_ZONE = 'America/Mexico_City';
export const LOCALE = 'es-MX';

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
});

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
});
