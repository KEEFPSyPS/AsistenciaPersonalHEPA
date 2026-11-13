/**
 * Utilidades de fechas y textos con zona horaria única.
 *
 * Regla del proyecto: en Firestore las fechas se guardan en UTC
 * (`ts` = serverTimestamp) o como epoch milisegundos (`clientTs`).
 *
 * TODA la presentación de fecha y hora pasa por `formatDateTime()` de este
 * archivo (`Intl.DateTimeFormat` con `timeZone` = `TIME_ZONE` de `config.js`).
 * Nunca se usa la zona del dispositivo: el resultado es el mismo en una tablet
 * en Los Ángeles que en un equipo en Ciudad de México.
 *
 * La zona solo se usa para MOSTRAR, para calcular `dayKey` (AAAA-MM-DD) y para
 * traducir un día local a su rango UTC de consulta.
 */
import { LOCALE, TIME_ZONE } from '../config.js';

/* ------------------------------ Formateadores ------------------------------ */
// Se crean una vez (son caros) y se reutilizan.

/** AAAA-MM-DD, HH:MM:SS en la zona configurada (partes numéricas). */
const PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Hora 24 h legible (19:11) en la zona configurada. */
const TIME_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Fecha numérica DD/MM/AAAA en la zona configurada. */
const DATE_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Fecha y hora completas ("13/11/2026, 19:11") en la zona configurada. */
const DATE_TIME_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Fecha larga ("viernes, 13 de noviembre de 2026") en la zona configurada. */
const LONG_DATE_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** Fecha larga sin año ("viernes, 13 de noviembre"). */
const LONG_DATE_NO_YEAR_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** Fecha y hora largas para encabezados de reportes. */
const LONG_DATE_TIME_FORMATTER = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Epoch ms → objeto Date (acepta Date, number, Timestamp de Firestore o string ISO). */
export function toDate(value) {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  // Firestore Timestamp
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  return null;
}

/**
 * Partes de una fecha (año, mes, día, hora, minuto) en la zona configurada.
 * @param {Date|number|string} value
 */
export function zonedParts(value) {
  const date = toDate(value);
  if (!date) return null;
  const parts = Object.create(null);
  for (const part of PARTS_FORMATTER.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  // `en-CA` devuelve hour "24" a medianoche en algunos motores.
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour,
    minute: parts.minute,
    second: parts.second,
  };
}

/** AAAA-MM-DD en la zona horaria configurada. */
export function dayKeyOf(value) {
  const parts = zonedParts(value);
  if (!parts) return '';
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** AAAA-MM-DD del día de hoy en la zona configurada. */
export function todayKey() {
  return dayKeyOf(new Date());
}

/** HH:MM (24 h) en la zona configurada. */
export function formatTime(value) {
  const date = toDate(value);
  if (!date) return '';
  return TIME_FORMATTER.format(date);
}

/** DD/MM/AAAA en la zona configurada. */
export function formatDate(value) {
  const date = toDate(value);
  if (!date) return '';
  return DATE_FORMATTER.format(date);
}

/** DD/MM corto a partir de una cadena AAAA-MM-DD (sin conversión de zona). */
export function formatDayKeyShort(dayKey) {
  if (!dayKey || typeof dayKey !== 'string') return '';
  const [year, month, day] = dayKey.split('-');
  if (!year || !month || !day) return dayKey;
  return `${day}/${month}`;
}

/**
 * ÚNICA función de formato de fecha y hora de la aplicación.
 *
 * Siempre usa `timeZone: TIME_ZONE` (configuración del negocio), nunca la zona
 * del dispositivo. La usan la lista, las exportaciones, los rechazados, los
 * avisos y la pantalla de diagnóstico.
 *
 * @param {Date|number|string} value instante a mostrar
 * @param {'short'|'date'|'time'|'long'} [style]
 *   · `short` (por defecto) → "13/11/2026, 19:11"
 *   · `date`               → "13/11/2026"
 *   · `time`               → "19:11" (24 h)
 *   · `long`               → "viernes, 13 de noviembre de 2026"
 * @returns {string} texto formateado o '' si el valor no es válido
 */
export function formatDateTime(value, style = 'short') {
  const date = toDate(value);
  if (!date) return '';
  switch (style) {
    case 'date':
      return DATE_FORMATTER.format(date);
    case 'time':
      return TIME_FORMATTER.format(date);
    case 'long':
      return LONG_DATE_FORMATTER.format(date);
    default:
      return DATE_TIME_FORMATTER.format(date);
  }
}

/**
 * Instante UTC que corresponde al mediodía del día local indicado.
 *
 * Se toma el mediodía a propósito: así, aunque una zona cambie de hora en esa
 * fecha, el instante sigue perteneciendo a ese mismo día local. No sirve para
 * ordenar datos reales; solo para formatear una fecha sin que la zona la mueva.
 *
 * @param {string} dayKey AAAA-MM-DD
 * @returns {Date|null}
 */
export function localNoonUtc(dayKey) {
  if (!dayKey || typeof dayKey !== 'string') return null;
  const [year, month, day] = dayKey.split('-').map(Number);
  if (!year || !month || !day) return null;
  const ref = new Date(Date.UTC(year, month - 1, day, 17, 0, 0));
  // El desfase llega como "minutos al oeste de UTC" (México = 360), así que se
  // SUMAN al reloj local para obtener el instante UTC equivalente.
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0) + timeZoneOffsetMinutes(ref) * 60000);
}

/**
 * DD/MM/AAAA completo a partir de una cadena AAAA-MM-DD (sin conversión de zona).
 * @param {string} dayKey
 * @returns {string}
 */
export function formatDayKeyFull(dayKey) {
  if (!dayKey || typeof dayKey !== 'string') return '';
  const [year, month, day] = dayKey.split('-');
  if (!year || !month || !day) return dayKey;
  return `${day}/${month}/${year}`;
}

/**
 * Fecha larga de un día del calendario, en la zona configurada.
 * Omite el año cuando es el año actual (el encabezado no repite "2026").
 * @param {string} dayKey AAAA-MM-DD
 * @returns {string} p. ej. "viernes, 13 de noviembre"
 */
export function formatLongDay(dayKey) {
  const instante = localNoonUtc(dayKey);
  if (!instante) return '';
  const formatter = dayKey.slice(0, 4) === todayKey().slice(0, 4)
    ? LONG_DATE_NO_YEAR_FORMATTER
    : LONG_DATE_FORMATTER;
  return formatter.format(instante);
}

/** Marca de tiempo legible para encabezados de reportes. */
export function nowLabel() {
  return LONG_DATE_TIME_FORMATTER.format(new Date());
}

/**
 * Convierte un `<input type="date">` (AAAA-MM-DD) a los límites UTC
 * de ese día en la zona configurada, para filtrar por epoch ms.
 *
 * El desfase se toma de la zona CONFIGURADA (no del dispositivo) y se mide a
 * las 12:00 UTC, lejos de la medianoche y lejos de cualquier cambio de horario.
 * México (UTC−6) devuelve `offsetMinutes = 360`, que se SUMA: las 00:00 del día
 * local son las 06:00Z del mismo día.
 * @param {string} dayKey
 * @returns {{start:number, end:number}|null}
 */
export function dayKeyRange(dayKey) {
  if (!dayKey) return null;
  const [year, month, day] = dayKey.split('-').map(Number);
  if (!year || !month || !day) return null;
  const offsetMinutes = timeZoneOffsetMinutes(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
  const start = Date.UTC(year, month - 1, day, 0, 0, 0) + offsetMinutes * 60000;
  const end = Date.UTC(year, month - 1, day, 23, 59, 59, 999) + offsetMinutes * 60000;
  return { start, end };
}

/** Formateador para calcular el desfase de la zona configurada. */
const OFFSET_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Diferencia en minutos entre UTC y la zona configurada para una fecha dada.
 * Positivo al oeste de Greenwich (México = 360: UTC−6).
 */
function timeZoneOffsetMinutes(date) {
  const parts = Object.create(null);
  for (const part of OFFSET_FORMATTER.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    parts.hour === '24' ? 0 : Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return (date.getTime() - asUTC) / 60000;
}

/** Segundos transcurridos entre dos instantes. */
export function secondsBetween(fromValue, toValue = Date.now()) {
  const from = toDate(fromValue);
  if (!from) return Infinity;
  return Math.abs(toValue - from.getTime()) / 1000;
}
