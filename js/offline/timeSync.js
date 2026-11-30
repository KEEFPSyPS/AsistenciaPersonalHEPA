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

/** Cada cuánto se vuelve a medir (15 minutos como máximo, `CLOCK_RECHECK_MS`). */
export const CLOCK_RECHECK_MS = 15 * 60 * 1000;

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
  const verdict = evaluateClock(offsetMs, { toleranceMs });
  return verdict;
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
/** Código interno: el dispositivo ya no está autorizado. */
export const CODIGO_NO_AUTORIZADO = 'dispositivo-no-autorizado';

/**
 * Códigos de Firebase Auth que significan «este dispositivo ya no vale».
 * NO son un fallo de red: la cola local se conserva y el registro se BLOQUEA.
 */
export const CODIGOS_NO_AUTORIZADO = Object.freeze([
  'auth/user-disabled',
  'auth/user-token-expired',
  'auth/user-not-found',
  'auth/invalid-user-token',
]);

/**
 * Clasifica el fallo de `getIdTokenResult(true)`.
 *
 *  - `red`            → `auth/network-request-failed` u otro error de red:
 *                       estado «desconocido» (permite registrar y marca local).
 *  - `no-autorizado`  → el dispositivo ya no está autorizado: BLOQUEA, conserva
 *                       la cola y muestra el aviso correspondiente.
 *  - `desconocido`    → cualquier otro error: se trata como red (no se inventa
 *                       un bloqueo por un fallo que no sabemos interpretar).
 *
 * @param {unknown} error
 * @returns {{tipo: 'red'|'no-autorizado'|'desconocido', codigo: string, mensaje: string}}
 */
export function clasificarErrorAuth(error) {
  const codigo = String(error?.code ?? error?.name ?? '').trim();
  if (CODIGOS_NO_AUTORIZADO.includes(codigo)) {
    return {
      tipo: 'no-autorizado',
      codigo,
      mensaje: 'Este dispositivo ya no está autorizado. Contacta al administrador.',
    };
  }
  if (codigo === 'auth/network-request-failed' || codigo === 'auth/timeout' || codigo === 'TimeoutError') {
    return { tipo: 'red', codigo, mensaje: '' };
  }
  return { tipo: 'desconocido', codigo, mensaje: '' };
}

/** Estados del reloj. */
export const CLOCK_STATE = Object.freeze({
  /** Hora confiable: se puede registrar. */
  OK: 'ok',
  /** Desfase mayor de 2 minutos: NO se registra ni se encola nada. */
  BLOCKED: 'blocked',
  /** No se pudo medir: se permite y el registro se marca solo en este equipo. */
  UNVERIFIED: 'unverified',
  /** El dispositivo ya no está autorizado: no se registra y se conserva la cola. */
  NO_AUTORIZADO: 'no-autorizado',
});

/**
 * Texto legible del desfase: "2 h 00 min", "3 min 20 s", "45 s".
 * @param {number} ms
 * @returns {string}
 */
export function formatOffset(ms) {
  const total = Math.round(Math.abs(Number(ms) || 0) / 1000);
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const segundos = total % 60;
  if (horas > 0) return `${horas} h ${String(minutos).padStart(2, '0')} min`;
  if (minutos > 0) return `${minutos} min${segundos ? ` ${segundos} s` : ''}`;
  return `${segundos} s`;
}

/**
 * Mensaje grande y accionable cuando el registro esta bloqueado.
 * No lleva datos de personas: solo el desfase y los pasos del sistema.
 * @param {number} offsetMs desfase (positivo = adelantado)
 * @returns {string}
 */
export function clockBlockedMessage(offsetMs) {
  const adelantado = Number(offsetMs) > 0;
  return `La fecha u hora de este dispositivo est\u00e1 ${formatOffset(offsetMs)} `
    + `${adelantado ? 'adelantada' : 'atrasada'}. `
    + 'Act\u00edvalas en autom\u00e1tico en Ajustes y vuelve a intentar.\n\n'
    + 'En Android: Ajustes \u2192 Sistema \u2192 Fecha y hora \u2192 "Usar la hora proporcionada por la red" '
    + '(o "Fecha y hora autom\u00e1ticas").\n'
    + 'En Windows: Configuraci\u00f3n (Ajustes) \u2192 Hora e idioma \u2192 Fecha y hora \u2192 '
    + '"Establecer la hora autom\u00e1ticamente".';
}

/**
 * Decide el estado del reloj a partir de una medicion.
 * @param {number|null} offsetMs
 * @param {{toleranceMs?: number}} [options]
 * @returns {{state: string, blocked: boolean, offsetMs: number|null, message: string}}
 */
export function evaluateClock(offsetMs, { toleranceMs = CLOCK_TOLERANCE_MS } = {}) {
  if (offsetMs === null || offsetMs === undefined || !Number.isFinite(offsetMs)) {
    return { state: CLOCK_STATE.UNVERIFIED, blocked: false, offsetMs: null, message: '' };
  }
  if (Math.abs(offsetMs) > toleranceMs) {
    return { state: CLOCK_STATE.BLOCKED, blocked: true, offsetMs, message: clockBlockedMessage(offsetMs) };
  }
  return { state: CLOCK_STATE.OK, blocked: false, offsetMs, message: '' };
}

/**
 * Desfase usando una ANCLA MONOTONA: si el usuario cambia el reloj con la app
 * abierta, `mono()` no salta y el cambio se detecta.
 * @param {number} serverTimeMs instante del servidor (ms)
 * @param {{nowValue: number, monoValue: number}} anchor punto de medida
 * @param {{now: () => number, mono: () => number}} clock relojes actuales
 * @returns {{offsetMs: number, driftSinceAnchorMs: number}}
 */
export function offsetWithAnchor(serverTimeMs, anchor, clock) {
  const nowNow = clock.now();
  const monoNow = clock.mono();
  const since = Math.max(0, monoNow - anchor.monoValue);
  const projected = anchor.nowValue + since;
  return { offsetMs: Math.round(projected - serverTimeMs), driftSinceAnchorMs: Math.round(nowNow - projected) };
}

/**
 * Interpreta el `issuedAtTime` de `getIdTokenResult` (RFC 3339).
 * @param {string} issuedAtTime
 * @returns {number|null}
 */
export function parseIssuedAt(issuedAtTime) {
  const value = String(issuedAtTime || '').trim();
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Estado del reloj AHORA, sin volver a medir: es lo que consulta cualquier
 * camino que vaya a registrar (kiosco o panel).
 * @returns {{state: string, blocked: boolean, offsetMs: number|null, message: string}}
 */
export function clockStatus() {
  if (!last) return evaluateClock(null);
  if (last.state === CLOCK_STATE.BLOCKED) return evaluateClock(last.offsetMs);
  if (last.state === CLOCK_STATE.NO_AUTORIZADO) {
    return {
      state: CLOCK_STATE.NO_AUTORIZADO,
      blocked: true,
      offsetMs: null,
      message: last.message,
      authCode: last.authCode ?? '',
    };
  }
  if (last.state === CLOCK_STATE.UNVERIFIED || last.source === 'none') return evaluateClock(null);
  return evaluateClock(last.offsetMs);
}

/**
 * Medidor con TODO inyectable (pruebas y produccion):
 * `tokenProvider` (de donde sale el `iat` del servidor) y `dateHeaderProvider`
 * (respaldo). Ninguno de los dos se llama si no hay red.
 *
 * @param {object} [options]
 * @returns {{check: Function, status: Function, trustNow: Function, set: Function}}
 */
export function createClock({
  tokenProvider = null,
  dateHeaderProvider = null,
  now = () => Date.now(),
  mono = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  offline = null,
  save = (offsetMs, checkedAt, source, anchor) => saveOffset(offsetMs, checkedAt, source, anchor),
  load = () => readSavedOffset(),
} = {}) {
  const estaEnLinea = () => (offline ? !offline() : isOnline());
  let current = last;

  const measure = async () => {
    if (typeof tokenProvider === 'function') {
      const startNow = now();
      try {
        const result = await tokenProvider();
        const endNow = now();
        const endMono = mono();
        const iat = typeof result === 'number'
          ? result
          : parseIssuedAt(result && result.issuedAtTime != null ? result.issuedAtTime : result);
        if (iat !== null) {
          const projected = offsetWithAnchor(iat, { nowValue: endNow, monoValue: endMono }, { now: () => endNow, mono: () => endMono });
          return { offsetMs: projected.offsetMs, checkedAt: endNow, source: 'auth', anchor: { nowValue: endNow, monoValue: endMono }, roundTripMs: endNow - startNow };
        }
      } catch (error) {
        // 1.0.1: se distingue RED de AUTORIZACIÓN. Si el dispositivo ya no está
        // autorizado se lanza con un código propio para bloquear el registro
        // (sin borrar nada); un fallo de red sigue por el respaldo.
        const clasificacion = clasificarErrorAuth(error);
        if (clasificacion.tipo === 'no-autorizado') {
          throw Object.assign(new Error(clasificacion.mensaje), { code: CODIGO_NO_AUTORIZADO, authCode: clasificacion.codigo });
        }
        // Sesion no disponible o red: se intenta el respaldo.
      }
    }
    if (typeof dateHeaderProvider === 'function') {
      const startNow = now();
      try {
        const header = await dateHeaderProvider();
        const endNow = now();
        const endMono = mono();
        const server = parseServerDate(header);
        if (server !== null) {
          return { offsetMs: computeClockOffset(server, startNow, endNow), checkedAt: endNow, source: 'server', anchor: { nowValue: endNow, monoValue: endMono }, roundTripMs: endNow - startNow };
        }
      } catch {
        // Sin red o bloqueado por la CSP: se usa el ultimo desfase conocido.
      }
    }
    return null;
  };

  return {
    async check() {
      let measured;
      try {
        measured = estaEnLinea() ? await measure() : null;
      } catch (error) {
        if (error?.code === CODIGO_NO_AUTORIZADO) {
          // El dispositivo ya no está autorizado: NO se registra, se conserva
          // la cola local y el aviso se muestra en el kiosco y en diagnóstico.
          current = {
            state: CLOCK_STATE.NO_AUTORIZADO,
            blocked: true,
            offsetMs: null,
            message: error.message,
            authCode: error.authCode ?? '',
            source: 'auth',
            checkedAt: now(),
            anchor: null,
          };
          last = current;
          return current;
        }
        throw error;
      }
      if (measured) {
        const verdict = evaluateClock(measured.offsetMs);
        current = { ...verdict, source: measured.source, checkedAt: measured.checkedAt, anchor: measured.anchor };
        try {
          save(measured.offsetMs, measured.checkedAt, measured.source, measured.anchor);
        } catch {
          // Sin almacenamiento: solo en memoria.
        }
        last = current;
        return current;
      }
      const saved = load();
      if (saved) {
        const verdict = evaluateClock(saved.offsetMs);
        current = {
          ...verdict,
          state: verdict.state === CLOCK_STATE.BLOCKED ? CLOCK_STATE.BLOCKED : CLOCK_STATE.UNVERIFIED,
          blocked: verdict.state === CLOCK_STATE.BLOCKED,
          source: 'saved',
          checkedAt: saved.checkedAt || 0,
          anchor: saved.anchor || null,
        };
        last = current;
        return current;
      }
      current = { ...evaluateClock(null), source: 'none', checkedAt: 0, anchor: null };
      last = current;
      return current;
    },

    status() {
      return current || last;
    },

    trustNow() {
      const estado = current || last;
      if (!estado || estado.source === 'none') return evaluateClock(null);
      if (!estado.anchor || !Number.isFinite(estado.offsetMs)) return evaluateClock(estado.offsetMs);
      const { driftSinceAnchorMs } = offsetWithAnchor(estado.checkedAt - estado.offsetMs, estado.anchor, { now, mono });
      if (Math.abs(driftSinceAnchorMs) > CLOCK_TOLERANCE_MS) return evaluateClock(null);
      return evaluateClock(estado.offsetMs);
    },

    set(estado) {
      current = estado;
      last = estado;
    },
  };
}

export async function checkClock({ fetchImpl, url, now = () => Date.now() } = {}) {
  const fetchFn = fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  const target = url ?? (typeof location !== 'undefined' ? location.href : '');
  const medidor = createClock({
    now,
    dateHeaderProvider: fetchFn && target
      ? async () => {
        const response = await fetchFn(target, {
          method: 'HEAD',
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'follow',
        });
        return response?.headers?.get?.('Date') ?? '';
      }
      : null,
  });
  // Sin token (no hay sesion) => `unverified` si no hay red; el llamador decide.
  const estado = await medidor.check();
  last = estado;
  return estado;
}

/**
 * Medidor de PRODUCCION: token de Firebase Auth (si hay sesion) y, si no, la
 * cabecera `Date` del propio sitio. Se usa desde `clockGuard.js`.
 *
 * @param {{getAuth?: () => (object|Promise<object|null>|null), fetchImpl?: Function, url?: string, now?: () => number}} [options]
 */
export function createProductionClock({ getAuth, fetchImpl, url, now = () => Date.now() } = {}) {
  const fetchFn = fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  const target = url ?? (typeof location !== 'undefined' ? location.href : '');
  const tokenProvider = async () => {
    // La app de Firebase se inicializa en diferido: se espera un poco a que
    // exista la sesión antes de darla por inexistente (máx. ~2 s).
    let auth = getAuth ? await getAuth() : null;
    for (let intento = 0; !auth && intento < 8; intento += 1) {
      await new Promise((resolver) => setTimeout(resolver, 250));
      auth = getAuth ? await getAuth() : null;
    }
    if (!auth?.currentUser?.getIdTokenResult) throw new Error('sin-sesion');
    return auth.currentUser.getIdTokenResult(true);
  };
  const dateHeaderProvider = fetchFn && target
    ? async () => {
      const response = await fetchFn(target, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow',
      });
      return response?.headers?.get?.('Date') ?? '';
    }
    : null;
  return createClock({ tokenProvider, dateHeaderProvider, now });
}
