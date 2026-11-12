/**
 * Registro del service worker, aviso de nueva versión y almacenamiento
 * persistente.
 *
 * Reglas de actualización:
 *  - NO se usa `skipWaiting` forzado: la versión nueva espera.
 *  - NO se recarga la página por cuenta propia.
 *  - Se muestra el aviso "Hay una nueva versión" con el botón "Actualizar".
 *  - En modo kiosco la actualización solo se aplica cuando no hay un
 *    registro en curso (lo decide la vista con `canApplyUpdate`).
 */
import { registerSW } from 'virtual:pwa-register';

let updateServiceWorker = null;
let onNeedRefreshHandler = null;
let waitingForIdle = false;

/** Indica si hay una versión nueva esperando. */
let updateAvailable = false;

/** Versión nueva anunciada por el service worker (si el build la conoce). */
let nextVersion = '';

/** ¿Hay una actualización esperando? */
export function hasUpdate() {
  return updateAvailable;
}

/** Versión de la actualización pendiente (cadena vacía si no se sabe). */
export function pendingUpdateVersion() {
  return nextVersion;
}

/**
 * Indica al módulo si es un momento seguro para actualizar.
 * @param {() => boolean} canApply
 */
export function setUpdateGuard(canApply) {
  onNeedRefreshHandler = canApply;
}

/**
 * Aplica la actualización pendiente.
 * @param {boolean} force ignora la comprobación de "registro en curso"
 */
export async function applyUpdate(force = false) {
  if (!updateServiceWorker || !updateAvailable) return false;
  if (!force && onNeedRefreshHandler && !onNeedRefreshHandler()) {
    // Hay un registro en curso: se intentará más tarde.
    waitingForIdle = true;
    return false;
  }
  updateAvailable = false;
  waitingForIdle = false;
  await updateServiceWorker(true);
  return true;
}

/** Reintenta la actualización si quedó en espera y ya es seguro. */
export function retryPendingUpdate() {
  if (waitingForIdle && updateAvailable && onNeedRefreshHandler?.()) {
    void applyUpdate();
  }
}

/**
 * Registra el service worker.
 * @param {{onUpdateAvailable?: (version: string) => void, version?: string}} handlers
 */
export function initServiceWorker({ onUpdateAvailable, version = '' } = {}) {
  if (!('serviceWorker' in navigator)) return;

  updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateAvailable = true;
      nextVersion = version;
      onUpdateAvailable?.(version);
    },
    onOfflineReady() {
      console.info('[PWA] La aplicación está lista para funcionar sin conexión.');
    },
    onRegisterError(error) {
      console.warn('[PWA] No se pudo registrar el service worker:', error?.message ?? error);
    },
  });
}

/**
 * Solicita almacenamiento persistente para que Chrome no borre la caché de
 * Firestore, el índice del kiosco ni el registro de envíos.
 */
export async function requestPersistentStorage() {
  try {
    if (!navigator.storage?.persist) return { persisted: false, supported: false };
    const persisted = await navigator.storage.persisted?.();
    const granted = persisted || await navigator.storage.persist();
    console.info(`[PWA] Almacenamiento persistente: ${granted ? 'concedido' : 'no concedido'}`);
    return { persisted: granted, supported: true };
  } catch {
    return { persisted: false, supported: false };
  }
}

/** Uso aproximado de almacenamiento (diagnóstico). */
export async function storageEstimate() {
  try {
    if (!navigator.storage?.estimate) return null;
    const { usage, quota } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}
