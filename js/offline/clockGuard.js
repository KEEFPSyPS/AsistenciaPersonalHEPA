/**
 * Guardián de la hora del dispositivo (1.0.1).
 *
 * Es la ÚNICA puerta que deben cruzar los caminos que registran (kiosco y
 * panel): antes de escribir, mide si hace falta y decide.
 *
 * Reglas:
 *  - Arranca, al reconectar y cada 15 min (`CLOCK_RECHECK_MS`) se mide.
 *  - Con red y sin medición válida → se mide ANTES de registrar.
 *  - Sin red y sin medición → se permite, pero el registro se marca SOLO en
 *    este dispositivo como «hora sin verificar» (no se añade nada al documento).
 *  - Desfase > 2 min → se BLOQUEA: no se escribe ni se encola.
 *
 * La medición usa `getIdTokenResult(true)` de la sesión de Firebase Auth
 * (app kiosco o admin) y, si no hay sesión, la cabecera `Date` del sitio.
 */
import { CLOCK_RECHECK_MS, CLOCK_STATE, createProductionClock } from './timeSync.js';

/** Último error de medición (solo para el diagnóstico). */
let lastError = '';

/** Medidor activo. */
let medidor = null;

/** Temporizador del refresco periódico. */
let timer = null;

/**
 * Crea (o reutiliza) el medidor de producción.
 *
 * @param {{getAuth: () => Promise<object|null>|object|null, fetchImpl?: Function}} options
 */
export function configureClock({ getAuth, fetchImpl } = {}) {
  medidor = createProductionClock({
    getAuth,
    fetchImpl,
  });
  return medidor;
}

/** Medidor actual (lo crea vacío si nadie lo configuró: todo «sin verificar»). */
function clock() {
  if (!medidor) medidor = createProductionClock({ getAuth: async () => null });
  return medidor;
}

/** Último error de la medición (texto corto, sin datos). */
export function clockLastError() {
  return lastError;
}

/** Mide ahora mismo (arranque, reconexión, o antes de registrar). */
export async function measureNow() {
  try {
    const resultado = await clock().check();
    lastError = '';
    return resultado;
  } catch (error) {
    // `check()` nunca debería lanzar; si lo hace, no se bloquea por un fallo
    // interno: se trata como «sin verificar».
    lastError = String(error?.name ?? 'error');
    return clock().trustNow();
  }
}

/**
 * ¿Se puede registrar ahora? Mide si hay red y no hay medición reciente.
 *
 * @param {{force?: boolean}} [options]
 * @returns {Promise<{state: string, blocked: boolean, offsetMs: number|null, message: string, unverified: boolean}>}
 */
export async function ensureClockReady({ force = false } = {}) {
  const estado = clock().status();
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const medido = estado && estado.source !== 'none' && estado.checkedAt > 0;
  const edad = medido ? Date.now() - estado.checkedAt : Infinity;
  const necesitaMedir = force || !medido || (online && edad > CLOCK_RECHECK_MS);
  const resultado = necesitaMedir ? await measureNow() : clock().trustNow();
  return {
    ...resultado,
    unverified: resultado.state !== CLOCK_STATE.OK,
  };
}

/** Arranca el refresco periódico (15 min). Devuelve la función para pararlo. */
export function startClockWatch() {
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void measureNow();
  }, CLOCK_RECHECK_MS);
  return stopClockWatch;
}

/** Detiene el refresco periódico. */
export function stopClockWatch() {
  if (timer) clearInterval(timer);
  timer = null;
}
