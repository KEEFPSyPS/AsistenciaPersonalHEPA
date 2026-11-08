/**
 * Contadores de seguridad persistidos en localStorage.
 *
 * Guarda los intentos fallidos, el bloqueo temporal (con su hora de fin) y
 * las marcas del anti-duplicado, de modo que recargar con F5 no los
 * reinicie. El anti-duplicado funciona igual con o sin conexión.
 */
import { MANUAL_ENTRY, STORAGE_KEYS } from '../config.js';

/** Estructura por defecto. */
function emptyState() {
  return { failedAttempts: 0, lockoutUntil: 0, recentChecks: {} };
}

/** Lee el estado persistido. */
export function readCounters() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.counters);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    return {
      failedAttempts: Number(parsed.failedAttempts) || 0,
      lockoutUntil: Number(parsed.lockoutUntil) || 0,
      recentChecks: parsed.recentChecks && typeof parsed.recentChecks === 'object' ? parsed.recentChecks : {},
    };
  } catch {
    return emptyState();
  }
}

/** Guarda el estado y devuelve lo guardado. */
function writeCounters(state) {
  try {
    localStorage.setItem(STORAGE_KEYS.counters, JSON.stringify(state));
  } catch {
    // Sin almacenamiento: los contadores viven solo en memoria.
  }
  return state;
}

/** Elimina marcas de anti-duplicado fuera de la ventana configurada. */
function pruneRecent(recentChecks, now) {
  const windowMs = MANUAL_ENTRY.duplicateWindowSeconds * 1000;
  const pruned = {};
  Object.entries(recentChecks).forEach(([key, timestamp]) => {
    if (Number.isFinite(timestamp) && now - timestamp < windowMs) pruned[key] = timestamp;
  });
  return pruned;
}

/** Registra un intento fallido y devuelve los segundos de bloqueo (0 si sigue libre). */
export function incrementFailedAttempt(now = Date.now()) {
  const state = readCounters();
  state.failedAttempts += 1;
  if (state.failedAttempts < MANUAL_ENTRY.maxFailedAttempts) {
    writeCounters(state);
    return 0;
  }
  state.failedAttempts = 0;
  state.lockoutUntil = now + MANUAL_ENTRY.lockoutSeconds * 1000;
  writeCounters(state);
  return MANUAL_ENTRY.lockoutSeconds;
}

/** Segundos restantes de bloqueo (0 si no hay bloqueo activo). */
export function lockoutRemaining(now = Date.now()) {
  const state = readCounters();
  if (!state.lockoutUntil) return 0;
  const remaining = Math.ceil((state.lockoutUntil - now) / 1000);
  if (remaining <= 0) {
    writeCounters({ ...state, failedAttempts: 0, lockoutUntil: 0 });
    return 0;
  }
  return remaining;
}

/** Intentos fallidos acumulados. */
export function failedAttempts(now = Date.now()) {
  const state = readCounters();
  // Si el bloqueo ya expiró, el contador se considera limpio.
  if (state.lockoutUntil && now >= state.lockoutUntil) return 0;
  return state.failedAttempts;
}

/** Limpia intentos y bloqueo tras un registro correcto. */
export function clearFailedAttempts() {
  const state = readCounters();
  return writeCounters({ ...state, failedAttempts: 0, lockoutUntil: 0 });
}

/** Marca un check como recién registrado (clave `personId|action`). */
export function rememberCheck(personId, actionId, now = Date.now()) {
  const state = readCounters();
  state.recentChecks[`${personId}|${actionId}`] = now;
  state.recentChecks = pruneRecent(state.recentChecks, now);
  return writeCounters(state);
}

/** Indica si existe una marca vigente para esa persona y acción. */
export function hasRecentCheck(personId, actionId, now = Date.now()) {
  const state = readCounters();
  const key = `${personId}|${actionId}`;
  const timestamp = state.recentChecks[key];
  if (!Number.isFinite(timestamp)) return false;
  return now - timestamp < MANUAL_ENTRY.duplicateWindowSeconds * 1000;
}

/** Devuelve las marcas vigentes (útil para pruebas y diagnóstico). */
export function recentChecks(now = Date.now()) {
  const state = readCounters();
  return pruneRecent(state.recentChecks, now);
}

/** Reinicia todos los contadores (pruebas y limpieza manual). */
export function resetCounters() {
  try {
    localStorage.removeItem(STORAGE_KEYS.counters);
  } catch {
    // Sin acceso al almacenamiento.
  }
  return emptyState();
}
