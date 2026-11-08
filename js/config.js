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
  /** Patrón aceptado: letras, números y guiones; 2 a 20 caracteres. */
  pattern: /^[A-Z0-9][A-Z0-9-]{1,19}$/,
  patternHint: 'Usa de 2 a 20 caracteres: letras, números o guiones. Ej. HEPA-001',
  minLength: 2,
  maxLength: 20,
});

/** Reglas de captura en la pantalla de registro manual por código. */
export const MANUAL_ENTRY = Object.freeze({
  /** Longitud máxima del código que se puede teclear en el kiosco. */
  maxCodeLength: 20,
  /** Segundos que el resultado se queda en pantalla antes de limpiarse. */
  autoClearSeconds: 6,
  /** Intentos fallidos permitidos antes del bloqueo temporal. */
  maxFailedAttempts: 5,
  /** Duración del bloqueo temporal, en segundos. */
  lockoutSeconds: 60,
  /** Segundos dentro de los cuales un segundo check idéntico se rechaza. */
  duplicateWindowSeconds: 30,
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
  pendingLogs: 'hepa.pendingLogs',
  theme: 'hepa.theme',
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

/** Mensajes de interfaz reutilizados. */
export const MESSAGES = Object.freeze({
  genericError: 'Ocurrió un error inesperado. Intenta de nuevo.',
  offline: 'Sin conexión. El registro se guardará y se enviará al reconectar.',
  notFoundCode: 'Código no registrado. Verifica con el administrador.',
  inactivePerson: 'Esta persona está inactiva. Contacta al administrador.',
  duplicateCheck: 'Ya se registró esta acción hace unos segundos. Espera un momento.',
  tooManyAttempts: 'Demasiados intentos fallidos. Intenta de nuevo en {seconds} segundos.',
  selectActionFirst: 'Selecciona primero el tipo de check.',
  emptyFields: 'Llena todos los campos.',
  duplicateCode: 'Ese código ya existe.',
  sessionExpired: 'Tu sesión expiró. Vuelve a iniciar sesión.',
});
