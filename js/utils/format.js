/**
 * Utilidades de fechas y textos con zona horaria única.
 *
 * Regla del proyecto: en Firestore las fechas se guardan en UTC
 * (`ts` = serverTimestamp) o como epoch milisegundos (`clientTs`).
 * La zona horaria configurada en `config.js` solo se usa para MOSTRAR
 * y para calcular `dayKey` (AAAA-MM-DD).
 */
import { TIME_ZONE, LOCALE } from '../config.js';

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
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.create(null);
  for (const part of formatter.formatToParts(date)) {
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

/** HH:MM en la zona configurada. */
export function formatTime(value) {
  const parts = zonedParts(value);
  if (!parts) return '';
  return `${parts.hour}:${parts.minute}`;
}

/** DD/MM/AAAA en la zona configurada. */
export function formatDate(value) {
  const parts = zonedParts(value);
  if (!parts) return '';
  return `${parts.day}/${parts.month}/${parts.year}`;
}

/** DD/MM corto a partir de una cadena AAAA-MM-DD (sin conversión de zona). */
export function formatDayKeyShort(dayKey) {
  if (!dayKey || typeof dayKey !== 'string') return '';
  const [year, month, day] = dayKey.split('-');
  if (!year || !month || !day) return dayKey;
  return `${day}/${month}`;
}

/** Fecha y hora completas legibles, en la zona configurada. */
export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

/** Marca de tiempo legible para encabezados de reportes. */
export function nowLabel() {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date());
}

/**
 * Convierte un `<input type="date">` (AAAA-MM-DD) a los límites UTC
 * de ese día en la zona configurada, para filtrar por epoch ms.
 * @param {string} dayKey
 * @returns {{start:number, end:number}|null}
 */
export function dayKeyRange(dayKey) {
  if (!dayKey) return null;
  const [year, month, day] = dayKey.split('-').map(Number);
  if (!year || !month || !day) return null;
  const offsetMinutes = timeZoneOffsetMinutes(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
  const start = Date.UTC(year, month - 1, day, 0, 0, 0) - offsetMinutes * 60000;
  const end = Date.UTC(year, month - 1, day, 23, 59, 59, 999) - offsetMinutes * 60000;
  return { start, end };
}

/**
 * Diferencia en minutos entre UTC y la zona configurada para una fecha dada.
 * Positivo al oeste de Greenwich (México = 360 normalmente).
 */
function timeZoneOffsetMinutes(date) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.create(null);
  for (const part of formatter.formatToParts(date)) {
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
