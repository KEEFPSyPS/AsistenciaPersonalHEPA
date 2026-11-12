/**
 * Utilidades del rango de fechas de los reportes (A-025, Bloque 4).
 *
 * - `rangeFromDayKeys(desde, hasta)` convierte dos fechas «AAAA-MM-DD» en el
 *   rango de marcas de tiempo que se usa en la consulta (zona horaria de la app).
 * - `estimateReads` da el número de lecturas que costará el rango, para avisar
 *   ANTES de lanzarlo.
 * - `describeRange` es el texto del aviso (rango, filas y lecturas estimadas).
 *
 * Funciones puras: se prueban sin Firestore ni navegador.
 */
import { EXPORT_MAX_ROWS, MAX_RANGE_ROWS } from '../repository.js';
import { dayKeyRange } from './format.js';

/** Personas y checks con los que se estima el volumen de un rango. */
export const ESTIMATE = Object.freeze({
  people: 100,
  checksPerDay: 4,
  /** Si el rango supera estos días se pide confirmación. */
  confirmBeyondDays: 90,
});

/**
 * Convierte dos fechas «AAAA-MM-DD» en `{ from, to }` (ms), cerrando el día.
 * Si falta una fecha, ese extremo queda abierto por ese lado.
 *
 * @param {string} desde
 * @param {string} hasta
 * @returns {{from: number, to: number}|null} `null` si no hay ninguna fecha válida
 */
export function rangeFromDayKeys(desde, hasta) {
  const start = desde ? dayKeyRange(desde) : null;
  const end = hasta ? dayKeyRange(hasta) : null;
  if (!start && !end) return null;
  return {
    from: start ? start.start : 0,
    to: end ? end.end : Number.MAX_SAFE_INTEGER,
  };
}

/**
 * Días que cubre un rango (para pedir confirmación si es muy largo).
 * @param {{from: number, to: number}} range
 */
export function rangeDays(range) {
  if (!range) return 0;
  return Math.max(1, Math.ceil((range.to - range.from + 1) / (24 * 60 * 60 * 1000)));
}

/**
 * Estimación de lecturas de un rango: personas × checks × días, redondeado a
 * páginas de 1000 (cada página es una lectura por documento que trae).
 * @param {number} days
 * @returns {number}
 */
export function estimateReads(days) {
  const expected = Math.max(0, days) * ESTIMATE.people * ESTIMATE.checksPerDay;
  return Math.ceil(expected / 1000) * 1000;
}

/**
 * ¿Hay que pedir confirmación antes de exportar este rango?
 * @param {number} days
 */
export function needsConfirmation(days) {
  return days > ESTIMATE.confirmBeyondDays;
}

/**
 * Aviso previo al exportar un rango.
 * @param {{from: number, to: number}} range
 * @param {{complete?: boolean}} [result] resultado de una descarga previa
 */
export function describeRange(range, { complete = true } = {}) {
  const days = rangeDays(range);
  const reads = estimateReads(days);
  const rows = days * ESTIMATE.people * ESTIMATE.checksPerDay;
  const parts = [
    `Rango: ${days} día${days === 1 ? '' : 's'}`,
    `~${rows.toLocaleString('es-MX')} filas esperadas`,
    `~${reads.toLocaleString('es-MX')} lecturas`,
  ];
  if (rows > EXPORT_MAX_ROWS) {
    parts.push(`supera el tope de ${EXPORT_MAX_ROWS.toLocaleString('es-MX')} filas: acota el rango`);
  }
  if (!complete) parts.push('incompleto');
  return parts.join(' · ');
}

export { EXPORT_MAX_ROWS, MAX_RANGE_ROWS };
