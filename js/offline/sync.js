/**
 * Reconciliación de envíos pendientes al volver a abrir la app o al
 * recuperar la conexión.
 *
 * La cola de envío es SIEMPRE la de Firestore. Este módulo solo:
 *   1. empuja una escritura de "latido" para forzar el vaciado de la cola
 *      pendiente (Firestore la sincroniza sola, pero un `get` fuerza el
 *      intento inmediato al recuperar la red),
 *   2. reconcilia el registro local comprobando con `getDocFromServer`
 *      aquellos envíos que quedaron pendientes de una sesión anterior.
 *
 * Nunca reescribe documentos para no crear duplicados ni falsos rechazos.
 */
import { OFFLINE } from '../config.js';
import { logExistsOnServer } from '../repository.js';
import { SEND_STATE, entriesByState, markRejected, markSynced, readLedger } from './ledger.js';

let syncTimer = null;
let listeners = [];
let onlineHandler = null;
let visibilityHandler = null;

/** Notifica a la interfaz que el estado de la cola cambió. */
function notify() {
  listeners.forEach((listener) => listener(queueSummary()));
}

/** Suscribe un manejador a los cambios del registro de envíos. */
export function onQueueChange(handler) {
  listeners.push(handler);
  return () => {
    listeners = listeners.filter((item) => item !== handler);
  };
}

/**
 * Resumen de la cola para la interfaz.
 * @param {number} [now] instante de referencia (para pruebas)
 */
export function queueSummary() {
  const entries = readLedger();
  return {
    pending: entries.filter((entry) => entry.state === SEND_STATE.PENDING).length,
    rejected: entries.filter((entry) => entry.state === SEND_STATE.REJECTED).length,
    synced: entries.filter((entry) => entry.state === SEND_STATE.SYNCED).length,
    total: entries.length,
  };
}

/**
 * Reconcilia los envíos que quedaron pendientes de sesiones anteriores.
 * Se ejecuta con conexión: si el documento ya existe en el servidor se
 * marca como sincronizado; si no existe, se marca como rechazado con el
 * motivo "no confirmado".
 *
 * @param {boolean} all true para revisar TODOS los pendientes (arranque),
 *   false para revisar solo los que superaron la ventana de rechazo.
 */
export async function reconcilePending(all = false) {
  const pending = entriesByState(SEND_STATE.PENDING);
  const stale = all
    ? pending
    : pending.filter((entry) => Date.now() - entry.updatedAt > OFFLINE.rejectionWindowSeconds * 1000);
  if (stale.length === 0) return { checked: 0, synced: 0, rejected: 0 };

  let synced = 0;
  let rejected = 0;
  for (const entry of stale) {
    try {
      const exists = await logExistsOnServer(entry.id);
      if (exists) {
        markSynced(entry.id);
        synced += 1;
      } else {
        markRejected(entry.id, 'not-confirmed');
        rejected += 1;
      }
    } catch {
      // Sin red o sin permiso de lectura: se deja pendiente para el próximo intento.
    }
  }
  notify();
  return { checked: stale.length, synced, rejected };
}

/**
 * Arranca el ciclo de sincronización.
 * Firestore sincroniza solo mientras la app está abierta; aquí se fuerza una
 * comprobación periódica y al recuperar la red o el foco.
 */
export function startSyncLoop({ intervalSeconds = OFFLINE.syncIntervalSeconds } = {}) {
  stopSyncLoop();
  const run = () => {
    // En el arranque y al recuperar la red se revisan TODOS los pendientes;
    // el ciclo periódico solo revisa los que superaron la ventana.
    void reconcilePending(true);
    notify();
  };
  run();
  syncTimer = setInterval(run, intervalSeconds * 1000);

  onlineHandler = run;
  visibilityHandler = () => {
    if (document.visibilityState === 'visible') run();
    else pauseSyncLoop();
  };
  window.addEventListener('online', onlineHandler);
  document.addEventListener('visibilitychange', visibilityHandler);
  return stopSyncLoop;
}

/**
 * Pausa el ciclo periódico mientras la pestaña está en segundo plano (A-017).
 *
 * Con la pantalla apagada o la pestaña oculta no tiene sentido consultar el
 * servidor cada 30 s: gasta batería y lecturas. Al volver a primer plano,
 * `resumeSyncLoop()` lo reanuda y hace una comprobación inmediata (incluidos
 * los checks que se hicieron con la pantalla apagada, si el navegador no los
 * envió solo).
 */
export function pauseSyncLoop() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = null;
}

/**
 * Reanuda el ciclo y comprueba los pendientes ahora mismo.
 * @returns {Promise<{checked: number, synced: number, rejected: number}>|null}
 */
export async function resumeSyncLoop() {
  if (!syncTimer && onlineHandler) {
    syncTimer = setInterval(() => void reconcilePending(false), OFFLINE.syncIntervalSeconds * 1000);
  }
  if (!onlineHandler) return null;
  return syncNow();
}

/** Detiene el ciclo de sincronización. */
export function stopSyncLoop() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = null;
  if (onlineHandler) window.removeEventListener('online', onlineHandler);
  if (visibilityHandler) document.removeEventListener('visibilitychange', visibilityHandler);
  onlineHandler = null;
  visibilityHandler = null;
}

/**
 * Indica si el ciclo periódico está activo (no pausado ni detenido).
 * Sirve para las pruebas y para la pantalla de diagnóstico (A-044).
 */
export function isSyncLoopRunning() {
  return syncTimer !== null;
}

/** Fuerza una comprobación inmediata (botón "Sincronizar ahora"). */
export async function syncNow() {
  const result = await reconcilePending(true);
  notify();
  return result;
}
