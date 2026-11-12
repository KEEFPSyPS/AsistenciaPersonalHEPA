/**
 * Comprobación del RELOJ DEL DISPOSITIVO (A-016).
 *
 * Si la tablet tiene la fecha u hora mal, `clientTs` sale mal y la regla del
 * servidor puede rechazar el registro (`clientTs` solo admite −30 días … +5
 * minutos respecto a `request.time`).
 *
 * Cómo se comprueba, SIN colecciones nuevas y SIN tocar reglas:
 *
 *  1. Con red, se hace una petición `HEAD` a la propia URL de la app con
 *     `cache: 'no-store'` y se compara `Date.now()` con la cabecera `Date` de
 *     la respuesta (la pone el servidor de Hosting).
 *  2. Se descuenta la mitad del tiempo de ida y vuelta para no confundir la
 *     latencia con un desfase.
 *  3. Si la diferencia supera 2 minutos, el registro se bloquea y se pide
 *     revisar la fecha y hora de la tablet.
 *  4. Sin red se usa el último desfase conocido, guardado en el dispositivo.
 *
 * Este módulo no toca el DOM ni Firestore: es lógica pura + `fetch`.
 */
import { STORAGE_KEYS } from '../config.js';

/** Diferencia permitida entre el reloj de la tablet y el del servidor. */
export const CLOCK_TOLERANCE_MS = 2 * 60 * 1000;

/** Cada cuánto se vuelve a comprobar con red (5 minutos). */
export const CLOCK_RECHECK_MS = 5 * 60 * 1000;

/** Último resultado conocido: `null` mientras no haya datos. */
let last = null;

/**
 * Calcula el desfase entre el reloj del dispositivo y la hora del servidor.
 *
 * Función pura: no hace la petición. `serverTimeMs` es el instante real del
 * servidor en el momento de la respuesta; `requestStart` y `requestEnd` son
 * los `Date.now()` locales antes y después.
 *
 * @param {number} serverTimeMs  instante del servidor (cabecera `Date`)
 * @param {number} requestStart  `Date.now()` justo antes de la petición
 * @param {number} requestEnd    `Date.now()` justo después
 * @returns {number|null} desfase en ms (positivo = la tablet va ADELANTADA)
 */
export function computeClockOffset(serverTimeMs, requestStart, requestEnd) {
  if (!Number.isFinite(serverTimeMs) || !Number.isFinite(requestStart) || !Number.isFinite(requestEnd)) {
    return null;
  }
  const roundTrip = Math.max(0, requestEnd - requestStart);
  const localAtResponse = requestStart + roundTrip / 2;
  return Math.round(localAtResponse - serverTimeMs);
}

/**
 * Interpreta una cabecera `Date` de HTTP.
 * @param {string} header valor de la cabecera
 * @returns {number|null} instante en ms, o `null` si no es válida
 */
export function parseServerDate(header) {
  const value = String(header ?? '').trim();
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Decide si el desfase impide registrar.
 * @param {number|null} offsetMs desfase en ms (positivo = tablet adelantada)
 * @param {number} [toleranceMs]
 * @returns {{blocked: boolean, offsetMs: number|null, message: string}}
 */
export function evaluateClockOffset(offsetMs, toleranceMs = CLOCK_TOLERANCE_MS) {
  if (offsetMs === null || offsetMs === undefined || !Number.isFinite(offsetMs)) {
    // Sin dato (nunca hubo red) no se bloquea: el servidor decidirá.
    return { blocked: false, offsetMs: null, message: '' };
  }
  const blocked = Math.abs(offsetMs) > toleranceMs;
  return {
    blocked,
    offsetMs,
    message: blocked ? 'Revisa la fecha y hora de la tablet' : '',
  };
}

/** Lee el último desfase guardado en el dispositivo. */
export function readSavedOffset() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.clockOffset);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Number.isFinite(parsed.offsetMs)) return null;
    return { offsetMs: parsed.offsetMs, checkedAt: parsed.checkedAt ?? 0, source: parsed.source ?? 'server' };
  } catch {
    return null;
  }
}

/** Guarda el desfase para usarlo cuando no haya red. */
function saveOffset(offsetMs, checkedAt, source) {
  try {
    localStorage.setItem(STORAGE_KEYS.clockOffset, JSON.stringify({ offsetMs, checkedAt, source }));
  } catch {
    // Sin almacenamiento: se usa solo en memoria.
  }
}

/** Último resultado de la comprobación (para diagnóstico y pruebas). */
export function lastClockCheck() {
  return last;
}

/** Fija el último resultado sin tocar el navegador (solo pruebas). */
export function __setLastClockCheck(value) {
  last = value;
}

/**
 * Comprueba el reloj contra el servidor de la propia app.
 *
 * Nunca lanza: si no hay red o la respuesta no trae `Date`, devuelve el último
 * desfase conocido (o «desconocido», que no bloquea).
 *
 * @param {{fetchImpl?: Function, url?: string, now?: () => number}} [options]
 * @returns {Promise<{blocked: boolean, offsetMs: number|null, source: 'server'|'saved'|'none', message: string, checkedAt?: number}>}
 */
export async function checkClock({ fetchImpl, url, now = () => Date.now() } = {}) {
  const fetchFn = fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  const target = url ?? (typeof location !== 'undefined' ? location.href : '');
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  if (fetchFn && target && online) {
    const started = now();
    try {
      const response = await fetchFn(target, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow',
      });
      const finished = now();
      const serverTime = parseServerDate(response?.headers?.get?.('Date'));
      if (serverTime !== null) {
        const offsetMs = computeClockOffset(serverTime, started, finished);
        const verdict = evaluateClockOffset(offsetMs);
        const checkedAt = finished;
        saveOffset(offsetMs, checkedAt, 'server');
        last = { ...verdict, source: 'server', checkedAt };
        return last;
      }
    } catch {
      // Sin red o petición bloqueada: se cae al último desfase conocido.
    }
  }

  const saved = readSavedOffset();
  if (saved) {
    const verdict = evaluateClockOffset(saved.offsetMs);
    last = { ...verdict, source: 'saved', checkedAt: saved.checkedAt };
    return last;
  }
  last = { blocked: false, offsetMs: null, source: 'none', message: '' };
  return last;
}
