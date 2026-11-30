/**
 * Diagnóstico de zona horaria y de relojes (visible en el panel).
 *
 * Responde tres preguntas que antes había que adivinar mirando Firestore:
 *
 *  1. ¿Qué zona usa la app?  → `TIME_ZONE` de `config.js` (una sola fuente).
 *  2. ¿Qué hora marca el dispositivo? → `Date.now()` del navegador.
 *  3. ¿Qué hora dice el servidor? → último desfase medido contra la cabecera
 *     `Date` de Hosting (`js/offline/timeSync.js`). Solo existe desde el sitio
 *     PUBLICADO: en `localhost` no hay esa cabecera y el desfase queda «sin
 *     datos».
 *
 * Y marca los registros en los que el reloj del dispositivo no era fiable:
 * un registro sincronizado en línea con `ts` (servidor) y `clientTs`
 * (dispositivo) separados por más de `CLOCK_DRIFT_FLAG_MS`.
 *
 * Funciones puras sobre datos: no tocan Firestore ni el DOM salvo el
 * formateo de la pantalla.
 */
import { CLOCK_DRIFT_FLAG_MS, TIME_ZONE } from '../config.js';
import { formatDateTime, toDate, zonedParts } from './format.js';

/** Fecha completa y hora del negocio para un instante (21/11/2026, 19:11). */
export function formatFull(value) {
  return formatDateTime(value, 'short');
}

/**
 * Diferencia (ms) entre la hora del servidor y la del dispositivo.
 * Positivo = el dispositivo iba ATRASADO (guardó un clientTs menor que el real).
 * @param {number} clientTs epoch ms del dispositivo
 * @param {number|Date|{toDate:Function}|null} ts `ts` del servidor
 * @returns {number|null} `null` si falta alguno de los dos
 */
export function serverVsClientDiffMs(clientTs, ts) {
  const server = toDate(ts);
  if (!server || !Number.isFinite(clientTs)) return null;
  return server.getTime() - clientTs;
}

/**
 * ¿El registro se guardó con el reloj del dispositivo desfasado?
 *
 * Solo aplica a registros sincronizados EN LÍNEA: cuando se registra sin
 * conexión el `ts` se pone al sincronizar, así que la diferencia incluye todo
 * el tiempo que estuvo en cola y no dice nada del reloj.
 *
 * @param {{clientTs?: number, ts?: any, syncStatus?: string, pending?: boolean}} log
 * @returns {boolean}
 */
export function hasClockDrift(log) {
  if (!log || log.syncStatus === 'pending' || log.pending) return false;
  const diff = serverVsClientDiffMs(log.clientTs, log.ts);
  return diff !== null && Math.abs(diff) > CLOCK_DRIFT_FLAG_MS;
}

/** Texto corto del desfase: "+2 h 00 min", "−3 min". */
export function describeDrift(ms) {
  if (!Number.isFinite(ms)) return '';
  const signo = ms >= 0 ? '+' : '−';
  const total = Math.abs(Math.round(ms / 60000));
  const horas = Math.floor(total / 60);
  const minutos = total % 60;
  if (horas === 0) return `${signo}${minutos} min`;
  return `${signo}${horas} h ${String(minutos).padStart(2, '0')} min`;
}

/** Desfase de la zona en un instante: "UTC−6", "UTC+0", "UTC−3:30". */
export function describeOffset(value = Date.now()) {
  const parts = zonedParts(value);
  if (!parts) return '';
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  // Al oeste de Greenwich el reloj local va detrás de UTC → signo negativo.
  const minutos = Math.round((asUTC - toDate(value).getTime()) / 60000);
  const signo = minutos >= 0 ? '+' : '−';
  const abs = Math.abs(minutos);
  const horas = Math.floor(abs / 60);
  const resto = abs % 60;
  return resto === 0 ? `UTC${signo}${horas}` : `UTC${signo}${horas}:${String(resto).padStart(2, '0')}`;
}

/**
 * Filas de la pantalla de diagnóstico.
 *
 * @param {{now?: () => number, clock?: {offsetMs?: number|null, source?: string, checkedAt?: number}}} [options]
 *   `clock` es el último resultado de `lastClockCheck()` (A-016).
 * @returns {{label: string, value: string, hint?: string}[]}
 */
export function diagnosticRows({ now = () => Date.now(), clock = null } = {}) {
  const localNow = now();
  const offsetMs = Number.isFinite(clock?.offsetMs) ? clock.offsetMs : null;
  const serverKnown = offsetMs !== null;
  // `offsetMs` > 0 significa que el dispositivo va ADELANTADO (A-016); para
  // deducir la hora real del servidor se le RESTA lo que va adelantado.
  const serverNow = serverKnown ? localNow - offsetMs : null;
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '—';
  // Cómo va el reloj del dispositivo respecto al servidor: +2 h = adelantado.
  const desfaseDispositivo = serverKnown ? offsetMs : null;

  return [
    {
      label: 'Zona horaria de la app',
      value: `${TIME_ZONE} (${describeOffset(localNow)})`,
      hint: 'Configurada en js/config.js. Nunca se usa la zona del dispositivo.',
    },
    // 1.0.1: estado de la autorización del dispositivo (el aviso también sale
    // en el kiosco). Un dispositivo revocado NO registra y conserva su cola.
    ...(clock?.state === 'no-autorizado'
      ? [{
        label: 'Dispositivo',
        value: 'Este dispositivo ya no está autorizado',
        hint: clock.authCode ? `Contacta al administrador. (${clock.authCode})` : 'Contacta al administrador.',
      }]
      : []),
    {
      label: 'Hora del dispositivo',
      value: formatFull(localNow),
      // La zona del equipo se muestra solo para comparar, no para calcular.
      hint: `El equipo está en ${deviceZone}${serverKnown ? ` · reloj ${describeDrift(desfaseDispositivo)} frente al servidor` : ''}.`,
    },
    {
      label: 'Hora del servidor',
      value: serverKnown ? formatFull(serverNow) : 'Sin datos',
      hint: serverKnown
        ? (clock.source === 'saved' ? 'Última medición guardada contra Hosting.' : 'Medida contra la cabecera Date de Hosting.')
        : 'Solo se conoce desde el sitio publicado (lectura de la cabecera Date de Hosting); en localhost no hay dato.',
    },
  ];
}

/**
 * Registros recientes con el reloj desfasado (para el aviso del panel).
 * @param {Array<object>} logs
 * @returns {Array<object>} como máximo los 5 más recientes
 */
export function driftedLogs(logs = []) {
  return logs.filter(hasClockDrift).slice(0, 5);
}
